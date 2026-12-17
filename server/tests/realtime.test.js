import http from 'node:http';
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { io as ioClient } from 'socket.io-client';
import { setupTestEnv, teardownTestEnv, loginAgent } from './helpers/testSetup.js';
import { seedDatabase } from '../src/seed/seedData.js';
import { attachSocketServer } from '../src/realtime/socket.js';

function connectSocket(port, cookieHeader) {
  return ioClient(`http://127.0.0.1:${port}`, {
    extraHeaders: cookieHeader ? { cookie: cookieHeader } : {},
    transports: ['websocket'],
    reconnection: false,
  });
}

function extractSessionCookie(agent, path = '/api/auth/me') {
  // Using supertest login response header directly in tests
  return agent.get(path);
}

describe('Phase 3: Authenticated Socket.IO, Live Tracking & Reconnect Resync', () => {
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
    ioServer.close();
    await new Promise((resolve) => httpServer.close(resolve));
    await teardownTestEnv();
  });

  beforeEach(async () => {
    const seed = await seedDatabase({ force: true, silent: true });
    demoPassword = seed.password;
  });

  async function loginWithCookie(email) {
    const { agent, user } = await loginAgent(app, email, demoPassword);
    const loginRes = await agent.post('/api/auth/login').send({ email, password: demoPassword });
    const rawCookie = loginRes.headers['set-cookie'][0].split(';')[0];
    return { agent, user, cookie: rawCookie };
  }

  it('rejects unauthenticated socket connections', async () => {
    const socket = connectSocket(port);
    const err = await new Promise((resolve) => {
      socket.on('connect_error', (e) => resolve(e));
    });
    expect(err.message).toBe('UNAUTHORIZED');
    socket.close();
  });

  it('blocks unauthorized user from joining an incident room and receiving broadcasts', async () => {
    const req1 = await loginWithCookie('requester@goldenhour.demo');
    const req2 = await loginWithCookie('requester2@goldenhour.demo');

    const sos = await req1.agent.post('/api/incidents').send({
      lng: -122.415,
      lat: 37.778,
      emergencyType: 'CARDIAC',
    });
    const incId = sos.body.incident._id;

    const socket2 = connectSocket(port, req2.cookie);
    await new Promise((resolve) => socket2.on('connect', resolve));

    const joinAck = await new Promise((resolve) => {
      socket2.emit('incident:join', { incidentId: incId }, resolve);
    });
    expect(joinAck.ok).toBe(false);
    expect(joinAck.error).toBe('FORBIDDEN');

    socket2.close();
  });

  it('broadcasts live ambulance location and ETA to authorized room and resyncs on reconnect', async () => {
    const req1 = await loginWithCookie('requester@goldenhour.demo');
    const driver1 = await loginWithCookie('driver1@goldenhour.demo');

    const sos = await req1.agent.post('/api/incidents').send({
      lng: -122.415,
      lat: 37.778,
      emergencyType: 'TRAUMA',
    });
    const incId = sos.body.incident._id;

    await driver1.agent.post(`/api/incidents/${incId}/accept`);

    const reqSocket = connectSocket(port, req1.cookie);
    const drvSocket = connectSocket(port, driver1.cookie);
    await Promise.all([
      new Promise((r) => reqSocket.on('connect', r)),
      new Promise((r) => drvSocket.on('connect', r)),
    ]);

    const joinAck = await new Promise((resolve) => {
      reqSocket.emit('incident:join', { incidentId: incId }, resolve);
    });
    expect(joinAck.ok).toBe(true);
    expect(joinAck.incident.status).toBe('ASSIGNED');

    const locPromise = new Promise((resolve) => {
      reqSocket.once('incident:location', resolve);
    });

    const drvAck = await new Promise((resolve) => {
      drvSocket.emit('driver:location', { lng: -122.416, lat: 37.779 }, resolve);
    });
    expect(drvAck.ok).toBe(true);

    const locEvent = await locPromise;
    expect(locEvent.incidentId).toBe(incId);
    expect(locEvent.coordinates).toEqual([-122.416, 37.779]);
    expect(locEvent.eta.isEstimate).toBe(true);
    expect(locEvent.eta.label).toContain('distance-based');

    // Simulate reconnect resync
    reqSocket.close();
    const reconnected = connectSocket(port, req1.cookie);
    await new Promise((r) => reconnected.on('connect', r));
    const syncAck = await new Promise((resolve) => {
      reconnected.emit('sync:active', {}, resolve);
    });
    expect(syncAck.ok).toBe(true);
    expect(syncAck.incident._id).toBe(incId);
    expect(syncAck.incident.assignedAmbulanceId.location.coordinates).toEqual([-122.416, 37.779]);

    reconnected.close();
    drvSocket.close();
  });
});
