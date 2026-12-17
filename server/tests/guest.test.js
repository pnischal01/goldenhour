import http from 'node:http';
import request from 'supertest';
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { io as ioClient } from 'socket.io-client';
import { setupTestEnv, teardownTestEnv, loginAgent } from './helpers/testSetup.js';
import { seedDatabase } from '../src/seed/seedData.js';
import { attachSocketServer } from '../src/realtime/socket.js';
import { createApp } from '../src/app.js';

describe('Phase 6: Guest SOS, Short-Lived Scoped Token, Duplicate & Rate-Limit Protection', () => {
  let app;
  let httpServer;
  let ioServer;
  let port;
  let demoPassword;

  beforeAll(async () => {
    const env = await setupTestEnv();
    app = env.app;
    demoPassword = env.seed.password;

    httpServer = http.createServer(app);
    ioServer = attachSocketServer(httpServer);
    await new Promise((resolve) => {
      httpServer.listen(0, '127.0.0.1', () => {
        port = httpServer.address().port;
        resolve();
      });
    });
  });

  afterAll(async () => {
    delete process.env.GUEST_SOS_RATE_LIMIT;
    ioServer.close();
    await new Promise((resolve) => httpServer.close(resolve));
    await teardownTestEnv();
  });

  beforeEach(async () => {
    delete process.env.GUEST_SOS_RATE_LIMIT;
    const seed = await seedDatabase({ force: true, silent: true });
    demoPassword = seed.password;
  });

  it('creates guest SOS without registration, scopes token to that single incident, and enforces duplicate protection', async () => {
    const { agent: req1 } = await loginAgent(app, 'requester@goldenhour.demo', demoPassword);
    const regSos = await req1.post('/api/incidents').send({
      lng: 83.316,
      lat: 17.722,
      emergencyType: 'TRAUMA',
    });
    const otherIncidentId = regSos.body.incident._id;

    const guestAgent = request.agent(app);
    const gRes = await guestAgent.post('/api/guest/sos').send({
      lng: 83.3065,
      lat: 17.7285,
      emergencyType: 'CARDIAC',
      severity: 'CRITICAL',
      guestKey: 'device-1',
    });

    expect(gRes.status).toBe(201);
    expect(gRes.body.incident.isGuest).toBe(true);
    expect(gRes.body.incident.status).toBe('OFFERED');
    expect(gRes.body.guestScope.expiresInSeconds).toBe(7200);

    const cookies = gRes.headers['set-cookie'];
    expect(cookies[0]).toContain('gh_guest_token=');
    expect(cookies[0]).toContain('HttpOnly');

    const guestIncId = gRes.body.incident._id;

    // Duplicate guest SOS rejected
    const dupRes = await guestAgent.post('/api/guest/sos').send({
      lng: 83.3065,
      lat: 17.7285,
      emergencyType: 'CARDIAC',
      guestKey: 'device-1',
    });
    expect(dupRes.status).toBe(409);
    expect(dupRes.body.error.code).toBe('ACTIVE_INCIDENT_EXISTS');

    // Guest can access own incident
    expect((await guestAgent.get(`/api/incidents/${guestIncId}`)).status).toBe(200);
    expect((await guestAgent.get('/api/guest/sos/active')).body.incident._id).toBe(guestIncId);

    // Guest CANNOT access another user's incident or authenticated endpoints
    expect((await guestAgent.get(`/api/incidents/${otherIncidentId}`)).status).toBe(403);
    expect((await guestAgent.get('/api/auth/me')).status).toBe(401);
    expect((await guestAgent.get('/api/hospitals')).status).toBe(401);
    expect((await guestAgent.get('/api/admin/analytics')).status).toBe(401);

    // Socket.IO room scoped strictly to guestIncId
    const rawCookie = cookies[0].split(';')[0];
    const gSocket = ioClient(`http://127.0.0.1:${port}`, {
      extraHeaders: { cookie: rawCookie },
      transports: ['websocket'],
      reconnection: false,
    });
    await new Promise((r) => gSocket.on('connect', r));

    const ownJoin = await new Promise((r) =>
      gSocket.emit('incident:join', { incidentId: guestIncId }, r)
    );
    expect(ownJoin.ok).toBe(true);

    const otherJoin = await new Promise((r) =>
      gSocket.emit('incident:join', { incidentId: otherIncidentId }, r)
    );
    expect(otherJoin.ok).toBe(false);
    expect(otherJoin.error).toBe('FORBIDDEN');
    gSocket.close();

    // Guest can cancel own incident
    const cancelRes = await guestAgent
      .patch(`/api/incidents/${guestIncId}/status`)
      .send({ status: 'CANCELLED' });
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.incident.status).toBe('CANCELLED');
  });

  it('enforces strict rate limits on POST /api/guest/sos', async () => {
    process.env.GUEST_SOS_RATE_LIMIT = '2';
    const limitedApp = createApp();

    const r1 = await request(limitedApp).post('/api/guest/sos').send({
      lng: 83.3065,
      lat: 17.7285,
      emergencyType: 'OTHER',
      guestKey: 'rate-1',
    });
    expect(r1.status).toBe(201);

    const r2 = await request(limitedApp).post('/api/guest/sos').send({
      lng: 83.316,
      lat: 17.722,
      emergencyType: 'OTHER',
      guestKey: 'rate-2',
    });
    expect(r2.status).toBe(201);

    const r3 = await request(limitedApp).post('/api/guest/sos').send({
      lng: 83.334,
      lat: 17.742,
      emergencyType: 'OTHER',
      guestKey: 'rate-3',
    });
    expect(r3.status).toBe(429);
    expect(r3.body.error.code).toBe('RATE_LIMITED');
  });
});
