import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { setupTestEnv, teardownTestEnv, loginAgent } from './helpers/testSetup.js';
import { seedDatabase } from '../src/seed/seedData.js';
import { Ambulance, Incident } from '../src/models/index.js';
import { processExpiredOffers } from '../src/services/dispatchService.js';

describe('Phase 2: Atomic Dispatch, Concurrency, Expiry & State Transitions', () => {
  let app;
  let demoPassword;

  beforeAll(async () => {
    const env = await setupTestEnv();
    app = env.app;
    demoPassword = env.seed.password;
  });

  afterAll(async () => {
    await teardownTestEnv();
  });

  beforeEach(async () => {
    const seed = await seedDatabase({ force: true, silent: true });
    demoPassword = seed.password;
  });

  it('enforces role access on SOS creation and driver actions', async () => {
    const { agent: driver } = await loginAgent(app, 'driver1@goldenhour.demo', demoPassword);
    const sosRes = await driver.post('/api/incidents').send({
      lng: 83.3065,
      lat: 17.7285,
      emergencyType: 'CARDIAC',
    });
    expect(sosRes.status).toBe(403);

    const { agent: req1 } = await loginAgent(app, 'requester@goldenhour.demo', demoPassword);
    const created = await req1.post('/api/incidents').send({
      lng: 83.3065,
      lat: 17.7285,
      emergencyType: 'CARDIAC',
    });
    expect(created.status).toBe(201);
    const incId = created.body.incident._id;

    const acceptAsRequester = await req1.post(`/api/incidents/${incId}/accept`);
    expect(acceptAsRequester.status).toBe(403);
  });

  it('enforces one active incident per requester', async () => {
    const { agent: req1 } = await loginAgent(app, 'requester@goldenhour.demo', demoPassword);
    const first = await req1.post('/api/incidents').send({
      lng: 83.3065,
      lat: 17.7285,
      emergencyType: 'TRAUMA',
    });
    expect(first.status).toBe(201);

    const second = await req1.post('/api/incidents').send({
      lng: 83.3075,
      lat: 17.7295,
      emergencyType: 'CARDIAC',
    });
    expect(second.status).toBe(409);
    expect(second.body.error.code).toBe('ACTIVE_INCIDENT_EXISTS');
  });

  it('offers the nearest available ambulance with a ~20s DB expiry and prevents unauthorized viewing', async () => {
    const { agent: req1 } = await loginAgent(app, 'requester@goldenhour.demo', demoPassword);
    const { agent: req2 } = await loginAgent(app, 'requester2@goldenhour.demo', demoPassword);

    // Coordinates right on AMB-103 (MVP Colony, Vizag: 83.3340, 17.7420)
    const res = await req1.post('/api/incidents').send({
      lng: 83.334,
      lat: 17.742,
      emergencyType: 'STROKE',
    });
    expect(res.status).toBe(201);
    const inc = res.body.incident;
    expect(inc.status).toBe('OFFERED');
    expect(inc.offeredAmbulanceId.callSign).toBe('AMB-103');

    const expiresInMs = new Date(inc.offerExpiresAt).getTime() - Date.now();
    expect(expiresInMs).toBeGreaterThan(10_000);
    expect(expiresInMs).toBeLessThanOrEqual(21_000);

    // Unauthorized requester2 cannot view requester1's incident
    const unauthView = await req2.get(`/api/incidents/${inc._id}`);
    expect(unauthView.status).toBe(403);
  });

  it('prevents two concurrent SOS requests from claiming the single available ambulance', async () => {
    // Keep only AMB-101 AVAILABLE; mark others OFFLINE
    await Ambulance.updateMany(
      { callSign: { $ne: 'AMB-101' } },
      { $set: { status: 'OFFLINE' } }
    );

    const { agent: req1 } = await loginAgent(app, 'requester@goldenhour.demo', demoPassword);
    const { agent: req2 } = await loginAgent(app, 'requester2@goldenhour.demo', demoPassword);

    const [res1, res2] = await Promise.all([
      req1.post('/api/incidents').send({ lng: 83.3065, lat: 17.7285, emergencyType: 'CARDIAC' }),
      req2.post('/api/incidents').send({ lng: 83.3065, lat: 17.7285, emergencyType: 'TRAUMA' }),
    ]);

    expect(res1.status).toBe(201);
    expect(res2.status).toBe(201);

    const statuses = [res1.body.incident.status, res2.body.incident.status].sort();
    expect(statuses).toEqual(['NO_AMBULANCE', 'OFFERED']);

    const amb101 = await Ambulance.findOne({ callSign: 'AMB-101' });
    expect(amb101.status).toBe('OFFERED');
    expect(amb101.activeIncidentId).toBeTruthy();
  });

  it('rejects driver accept after 20s expiry and reassigns to next nearest ambulance', async () => {
    const { agent: req1 } = await loginAgent(app, 'requester@goldenhour.demo', demoPassword);
    const { agent: driver1 } = await loginAgent(app, 'driver1@goldenhour.demo', demoPassword);

    // Near AMB-101 (Dwaraka Nagar, Vizag: 83.3065, 17.7285)
    const sos = await req1.post('/api/incidents').send({
      lng: 83.3065,
      lat: 17.7285,
      emergencyType: 'CARDIAC',
    });
    const incId = sos.body.incident._id;
    expect(sos.body.incident.offeredAmbulanceId.callSign).toBe('AMB-101');

    // Simulate 20s expiry elapsed in DB
    await Incident.findByIdAndUpdate(incId, {
      $set: { offerExpiresAt: new Date(Date.now() - 1000) },
    });

    const lateAccept = await driver1.post(`/api/incidents/${incId}/accept`);
    expect(lateAccept.status).toBe(409);
    expect(lateAccept.body.error.code).toBe('OFFER_EXPIRED');

    const refreshed = await req1.get(`/api/incidents/${incId}`);
    expect(refreshed.status).toBe(200);
    expect(refreshed.body.incident.status).toBe('OFFERED');
    expect(refreshed.body.incident.offeredAmbulanceId.callSign).not.toBe('AMB-101');
  });

  it('recovers expired offers stored in DB on startup sweep', async () => {
    const { agent: req1 } = await loginAgent(app, 'requester@goldenhour.demo', demoPassword);
    const sos = await req1.post('/api/incidents').send({
      lng: 83.3065,
      lat: 17.7285,
      emergencyType: 'RESPIRATORY',
    });
    const incId = sos.body.incident._id;
    const firstCallSign = sos.body.incident.offeredAmbulanceId.callSign;

    // Simulate downtime past offerExpiresAt
    await Incident.findByIdAndUpdate(incId, {
      $set: { offerExpiresAt: new Date(Date.now() - 5000) },
    });

    await processExpiredOffers();

    const refreshed = await req1.get(`/api/incidents/${incId}`);
    expect(refreshed.body.incident.status).toBe('OFFERED');
    expect(refreshed.body.incident.offeredAmbulanceId.callSign).not.toBe(firstCallSign);
  });

  it('reassigns on decline and transitions to NO_AMBULANCE when all ambulances decline', async () => {
    const { agent: req1 } = await loginAgent(app, 'requester@goldenhour.demo', demoPassword);
    const drivers = await Promise.all([
      loginAgent(app, 'driver1@goldenhour.demo', demoPassword),
      loginAgent(app, 'driver2@goldenhour.demo', demoPassword),
      loginAgent(app, 'driver3@goldenhour.demo', demoPassword),
      loginAgent(app, 'driver4@goldenhour.demo', demoPassword),
    ]);

    const sos = await req1.post('/api/incidents').send({
      lng: 83.3065,
      lat: 17.7285,
      emergencyType: 'OTHER',
    });
    let inc = sos.body.incident;
    const driverMap = new Map(drivers.map((d) => [d.user.ambulanceId, d.agent]));

    for (let i = 0; i < 4; i += 1) {
      expect(inc.status).toBe('OFFERED');
      const offeredId = inc.offeredAmbulanceId._id;
      const driverAgent = driverMap.get(offeredId);
      const decRes = await driverAgent.post(`/api/incidents/${inc._id}/decline`);
      expect(decRes.status).toBe(200);
      inc = decRes.body.incident;
    }

    expect(inc.status).toBe('NO_AMBULANCE');
    const availableCount = await Ambulance.countDocuments({ status: 'AVAILABLE' });
    expect(availableCount).toBe(4);
  });

  it('rejects invalid state transitions and supports full valid dispatch lifecycle', async () => {
    const { agent: req1 } = await loginAgent(app, 'requester@goldenhour.demo', demoPassword);
    const { agent: driver1 } = await loginAgent(app, 'driver1@goldenhour.demo', demoPassword);

    const sos = await req1.post('/api/incidents').send({
      lng: 83.3065,
      lat: 17.7285,
      emergencyType: 'CARDIAC',
    });
    const incId = sos.body.incident._id;

    // Cannot jump directly from OFFERED to ARRIVED
    const bad1 = await driver1.patch(`/api/incidents/${incId}/status`).send({ status: 'ARRIVED' });
    expect(bad1.status).toBe(409);
    expect(bad1.body.error.code).toBe('INVALID_TRANSITION');

    const acc = await driver1.post(`/api/incidents/${incId}/accept`);
    expect(acc.status).toBe(200);
    expect(acc.body.incident.status).toBe('ASSIGNED');

    // Cannot jump ASSIGNED -> HANDED_OVER
    const bad2 = await driver1.patch(`/api/incidents/${incId}/status`).send({ status: 'HANDED_OVER' });
    expect(bad2.status).toBe(409);

    const arrived = await driver1.patch(`/api/incidents/${incId}/status`).send({ status: 'ARRIVED' });
    expect(arrived.status).toBe(200);
    expect(arrived.body.incident.status).toBe('ARRIVED');

    const transporting = await driver1
      .patch(`/api/incidents/${incId}/status`)
      .send({ status: 'TRANSPORTING' });
    expect(transporting.status).toBe(200);
    expect(transporting.body.incident.status).toBe('TRANSPORTING');

    // Cannot cancel while TRANSPORTING
    const badCancel = await req1
      .patch(`/api/incidents/${incId}/status`)
      .send({ status: 'CANCELLED' });
    expect(badCancel.status).toBe(409);

    const handedOver = await driver1
      .patch(`/api/incidents/${incId}/status`)
      .send({ status: 'HANDED_OVER' });
    expect(handedOver.status).toBe(200);
    expect(handedOver.body.incident.status).toBe('HANDED_OVER');

    const amb101 = await Ambulance.findOne({ callSign: 'AMB-101' });
    expect(amb101.status).toBe('AVAILABLE');
    expect(amb101.activeIncidentId).toBeNull();
  });
});
