import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { setupTestEnv, teardownTestEnv, loginAgent } from './helpers/testSetup.js';
import { seedDatabase } from '../src/seed/seedData.js';
import { Ambulance, Incident, User } from '../src/models/index.js';
import { processNoAmbulanceQueue } from '../src/services/dispatchService.js';

describe('Phase 4: NO_AMBULANCE Retry Queue, Priority Order & Limits', () => {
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

  it('retries NO_AMBULANCE critical first then oldest when an ambulance becomes AVAILABLE', async () => {
    // Mark all ambulances OFFLINE so SOS hits NO_AMBULANCE
    await Ambulance.updateMany({}, { $set: { status: 'OFFLINE' } });

    const { agent: req1 } = await loginAgent(app, 'requester@goldenhour.demo', demoPassword);
    const { agent: req2 } = await loginAgent(app, 'requester2@goldenhour.demo', demoPassword);
    const { agent: driver1 } = await loginAgent(app, 'driver1@goldenhour.demo', demoPassword);

    // Older MODERATE incident
    const modRes = await req1.post('/api/incidents').send({
      lng: 83.3065,
      lat: 17.7285,
      emergencyType: 'OTHER',
      severity: 'MODERATE',
    });
    expect(modRes.body.incident.status).toBe('NO_AMBULANCE');
    const modId = modRes.body.incident._id;

    // Backdate createdAt to ensure MODERATE is older than CRITICAL
    await Incident.findByIdAndUpdate(modId, {
      $set: { createdAt: new Date(Date.now() - 60_000) },
    });

    // Newer CRITICAL incident
    const critRes = await req2.post('/api/incidents').send({
      lng: 83.3065,
      lat: 17.7285,
      emergencyType: 'CARDIAC',
      severity: 'CRITICAL',
    });
    expect(critRes.body.incident.status).toBe('NO_AMBULANCE');
    const critId = critRes.body.incident._id;

    // Driver 1 comes online -> CRITICAL must be offered first!
    const onlineRes = await driver1
      .patch('/api/ambulances/status')
      .send({ status: 'AVAILABLE' });
    expect(onlineRes.status).toBe(200);

    const critAfter = (await req2.get(`/api/incidents/${critId}`)).body.incident;
    const modAfter = (await req1.get(`/api/incidents/${modId}`)).body.incident;

    expect(critAfter.status).toBe('OFFERED');
    expect(critAfter.retryCount).toBe(1);
    expect(modAfter.status).toBe('NO_AMBULANCE');
    expect(modAfter.retryCount).toBe(0);
  });

  it('triggers retry queue on handover and enforces maxRetries limit', async () => {
    await Ambulance.updateMany(
      { callSign: { $ne: 'AMB-101' } },
      { $set: { status: 'OFFLINE' } }
    );

    const { agent: req1 } = await loginAgent(app, 'requester@goldenhour.demo', demoPassword);
    const { agent: req2 } = await loginAgent(app, 'requester2@goldenhour.demo', demoPassword);
    const { agent: driver1 } = await loginAgent(app, 'driver1@goldenhour.demo', demoPassword);

    // Requester 1 takes the only ambulance
    const first = await req1.post('/api/incidents').send({
      lng: 83.3065,
      lat: 17.7285,
      emergencyType: 'TRAUMA',
      severity: 'HIGH',
    });
    const firstId = first.body.incident._id;
    await driver1.post(`/api/incidents/${firstId}/accept`);

    // Requester 2 enters NO_AMBULANCE
    const second = await req2.post('/api/incidents').send({
      lng: 83.3065,
      lat: 17.7285,
      emergencyType: 'STROKE',
      severity: 'HIGH',
    });
    const secondId = second.body.incident._id;
    expect(second.body.incident.status).toBe('NO_AMBULANCE');

    // Requester 1 completes lifecycle -> handover frees AMB-101 -> triggers retry for Requester 2
    await driver1.patch(`/api/incidents/${firstId}/status`).send({ status: 'ARRIVED' });
    await driver1.patch(`/api/incidents/${firstId}/status`).send({ status: 'TRANSPORTING' });
    await driver1.patch(`/api/incidents/${firstId}/status`).send({ status: 'HANDED_OVER' });

    const secondAfter = (await req2.get(`/api/incidents/${secondId}`)).body.incident;
    expect(secondAfter.status).toBe('OFFERED');
    expect(secondAfter.retryCount).toBe(1);

    // Verify retry limit stops further retries when retryCount >= maxRetries
    await Incident.findByIdAndUpdate(secondId, {
      $set: { status: 'NO_AMBULANCE', retryCount: 3, maxRetries: 3, offeredAmbulanceId: null },
    });
    await Ambulance.updateOne({ callSign: 'AMB-101' }, { $set: { status: 'AVAILABLE', activeIncidentId: null } });

    const retried = await processNoAmbulanceQueue();
    expect(retried).toHaveLength(0);
    const exhausted = await Incident.findById(secondId);
    expect(exhausted.status).toBe('NO_AMBULANCE');
  });

  it('handles concurrent queue sweeps atomically without double-claiming one ambulance', async () => {
    await Ambulance.updateMany({}, { $set: { status: 'OFFLINE' } });
    const req1User = await User.findOne({ email: 'requester@goldenhour.demo' });
    const req2User = await User.findOne({ email: 'requester2@goldenhour.demo' });

    await Incident.create([
      {
        requesterId: req1User._id,
        emergencyType: 'CARDIAC',
        severity: 'CRITICAL',
        priorityRank: 1,
        status: 'NO_AMBULANCE',
        location: { type: 'Point', coordinates: [83.3065, 17.7285] },
      },
      {
        requesterId: req2User._id,
        emergencyType: 'TRAUMA',
        severity: 'HIGH',
        priorityRank: 2,
        status: 'NO_AMBULANCE',
        location: { type: 'Point', coordinates: [83.3065, 17.7285] },
      },
    ]);

    await Ambulance.updateOne({ callSign: 'AMB-101' }, { $set: { status: 'AVAILABLE', activeIncidentId: null } });

    // Run two concurrent queue processors
    await Promise.all([processNoAmbulanceQueue(), processNoAmbulanceQueue()]);

    const offeredCount = await Incident.countDocuments({ status: 'OFFERED' });
    expect(offeredCount).toBe(1);
    const amb = await Ambulance.findOne({ callSign: 'AMB-101' });
    expect(amb.status).toBe('OFFERED');
  });

  it('allows cancelling a NO_AMBULANCE incident while rejecting invalid transitions', async () => {
    await Ambulance.updateMany({}, { $set: { status: 'OFFLINE' } });
    const { agent: req1 } = await loginAgent(app, 'requester@goldenhour.demo', demoPassword);
    const sos = await req1.post('/api/incidents').send({
      lng: 83.3065,
      lat: 17.7285,
      emergencyType: 'OTHER',
    });
    const incId = sos.body.incident._id;

    const bad = await req1.patch(`/api/incidents/${incId}/status`).send({ status: 'HANDED_OVER' });
    expect(bad.status).toBe(409);

    const cancel = await req1.patch(`/api/incidents/${incId}/status`).send({ status: 'CANCELLED' });
    expect(cancel.status).toBe(200);
    expect(cancel.body.incident.status).toBe('CANCELLED');
  });
});
