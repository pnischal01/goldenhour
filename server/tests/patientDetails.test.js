import http from 'node:http';
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { io as ioClient } from 'socket.io-client';
import { setupTestEnv, teardownTestEnv, loginAgent } from './helpers/testSetup.js';
import { seedDatabase } from '../src/seed/seedData.js';
import { attachSocketServer } from '../src/realtime/socket.js';

describe('Phase 5: Patient Pre-Arrival Details & Visibility Controls', () => {
  let app;
  let httpServer;
  let ioServer;
  let port;
  let demoPassword;
  let hospitals;

  beforeAll(async () => {
    const env = await setupTestEnv();
    app = env.app;
    demoPassword = env.seed.password;
    hospitals = env.seed.hospitals;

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
    hospitals = seed.hospitals;
  });

  it('hides patientDetails from offered-but-unassigned driver and exposes only to requester, assigned driver, hospital and admin', async () => {
    const { agent: req1 } = await loginAgent(app, 'requester@goldenhour.demo', demoPassword);
    const { agent: req2 } = await loginAgent(app, 'requester2@goldenhour.demo', demoPassword);
    const { agent: driver1 } = await loginAgent(app, 'driver1@goldenhour.demo', demoPassword);
    const { agent: driver2 } = await loginAgent(app, 'driver2@goldenhour.demo', demoPassword);
    const { agent: hosp1 } = await loginAgent(app, 'hospital1@goldenhour.demo', demoPassword);
    const { agent: hosp4 } = await loginAgent(app, 'hospital4@goldenhour.demo', demoPassword);
    const { agent: admin } = await loginAgent(app, 'admin@goldenhour.demo', demoPassword);

    // Connect driver1 socket to verify driver:offer strips patientDetails before accept
    const loginRes = await driver1.post('/api/auth/login').send({
      email: 'driver1@goldenhour.demo',
      password: demoPassword,
    });
    const drvCookie = loginRes.headers['set-cookie'][0].split(';')[0];
    const drvSocket = ioClient(`http://127.0.0.1:${port}`, {
      extraHeaders: { cookie: drvCookie },
      transports: ['websocket'],
      reconnection: false,
    });
    await new Promise((r) => drvSocket.on('connect', r));
    const offerPromise = new Promise((r) => drvSocket.once('driver:offer', r));

    const sos = await req1.post('/api/incidents').send({
      lng: 83.3065,
      lat: 17.7285,
      emergencyType: 'CARDIAC',
      severity: 'CRITICAL',
      patientDetails: {
        ageGroup: 'SENIOR',
        consciousness: 'VERBAL',
        breathing: 'LABORED',
      },
    });
    expect(sos.status).toBe(201);
    expect(sos.body.incident.patientDetails).toEqual({
      ageGroup: 'SENIOR',
      consciousness: 'VERBAL',
      breathing: 'LABORED',
    });

    const incId = sos.body.incident._id;

    // Socket offer payload must NOT contain patientDetails before acceptance
    const offerEvent = await offerPromise;
    expect(offerEvent.incident._id).toBe(incId);
    expect(offerEvent.incident.patientDetails).toBeUndefined();
    drvSocket.close();

    // REST while OFFERED: offered driver1 must NOT see patientDetails yet
    const offeredView = await driver1.get('/api/incidents/active');
    expect(offeredView.body.incident._id).toBe(incId);
    expect(offeredView.body.incident.patientDetails).toBeUndefined();

    // Unrelated users blocked
    expect((await req2.get(`/api/incidents/${incId}`)).status).toBe(403);
    expect((await driver2.get(`/api/incidents/${incId}`)).status).toBe(403);
    expect((await hosp4.get(`/api/incidents/${incId}`)).status).toBe(403);

    // Driver1 accepts -> now assigned driver CAN see patientDetails
    const acc = await driver1.post(`/api/incidents/${incId}/accept`);
    expect(acc.status).toBe(200);
    expect(acc.body.incident.patientDetails).toEqual({
      ageGroup: 'SENIOR',
      consciousness: 'VERBAL',
      breathing: 'LABORED',
    });

    // Ensure hospital1 is requested -> hospital1 CAN see patientDetails
    await driver1
      .post(`/api/incidents/${incId}/hospital-request`)
      .send({ hospitalId: hospitals[0]._id.toString(), bedType: 'ICU' });
    const hospActive = await hosp1.get('/api/hospitals/me');
    const targetInc = hospActive.body.incidents.find((i) => i._id === incId);
    expect(targetInc).toBeTruthy();
    expect(targetInc.patientDetails).toEqual({
      ageGroup: 'SENIOR',
      consciousness: 'VERBAL',
      breathing: 'LABORED',
    });

    // Admin CAN see patientDetails
    const adminInc = await admin.get(`/api/incidents/${incId}`);
    expect(adminInc.status).toBe(200);
    expect(adminInc.body.incident.patientDetails).toEqual({
      ageGroup: 'SENIOR',
      consciousness: 'VERBAL',
      breathing: 'LABORED',
    });
  });
});
