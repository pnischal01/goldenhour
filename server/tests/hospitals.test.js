import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { setupTestEnv, teardownTestEnv, loginAgent } from './helpers/testSetup.js';
import { seedDatabase } from '../src/seed/seedData.js';
import { Hospital, Incident } from '../src/models/index.js';
import { processExpiredHospitalRequests } from '../src/services/hospitalService.js';

describe('Phase 4: Hospital Ranking, Readiness & Capacity Race Protection', () => {
  let app;
  let demoPassword;
  let hospitals;

  beforeAll(async () => {
    const env = await setupTestEnv();
    app = env.app;
    demoPassword = env.seed.password;
    hospitals = env.seed.hospitals;
  });

  afterAll(async () => {
    await teardownTestEnv();
  });

  beforeEach(async () => {
    const seed = await seedDatabase({ force: true, silent: true });
    demoPassword = seed.password;
    hospitals = seed.hospitals;
  });

  it('ranks hospitals by distance, free beds, ICU and specialty', async () => {
    const { agent: driver1 } = await loginAgent(app, 'driver1@goldenhour.demo', demoPassword);

    // Near King George Hospital (KGH) (83.3046, 17.7072) with CARDIAC
    const res = await driver1.get(
      '/api/hospitals/ranked?lng=83.305&lat=17.708&emergencyType=CARDIAC&severity=CRITICAL'
    );
    expect(res.status).toBe(200);
    expect(res.body.hospitals.length).toBe(4);
    expect(res.body.hospitals[0].name).toBe('King George Hospital (KGH)');
    expect(res.body.hospitals[0].specialtyMatch).toBe(true);

    // Explainable ranking breakdown checks
    for (const h of res.body.hospitals) {
      const b = h.scoreBreakdown;
      expect(b).toBeDefined();
      expect(typeof b.distanceScore).toBe('number');
      expect(typeof b.bedsScore).toBe('number');
      expect(typeof b.icuScore).toBe('number');
      expect(typeof b.specialtyScore).toBe('number');
      expect(typeof b.readinessScore).toBe('number');
      const expectedSum = Number(
        (b.readinessScore + b.distanceScore + b.bedsScore + b.icuScore + b.specialtyScore).toFixed(1)
      );
      expect(b.totalScore).toBe(expectedSum);
      expect(h.score).toBe(expectedSum);
      expect(Array.isArray(h.scoreReasons)).toBe(true);
    }
    expect(res.body.hospitals[0].scoreBreakdown.specialtyScore).toBe(150);

    // If KGH has 0 beds and not accepting, it ranks below ready hospitals
    await Hospital.findByIdAndUpdate(hospitals[0]._id, {
      $set: { freeBeds: 0, freeIcuBeds: 0, acceptingPatients: false },
    });
    const res2 = await driver1.get(
      '/api/hospitals/ranked?lng=83.305&lat=17.708&emergencyType=CARDIAC&severity=CRITICAL'
    );
    expect(res2.body.hospitals[0]._id).not.toBe(hospitals[0]._id.toString());
    expect(res2.body.hospitals[res2.body.hospitals.length - 1].isReady).toBe(false);
  });

  it('handles hospital request, decline, and accept with bed reservation', async () => {
    const { agent: req1 } = await loginAgent(app, 'requester@goldenhour.demo', demoPassword);
    const { agent: driver1 } = await loginAgent(app, 'driver1@goldenhour.demo', demoPassword);
    const { agent: hosp1 } = await loginAgent(app, 'hospital1@goldenhour.demo', demoPassword);
    const { agent: hosp2 } = await loginAgent(app, 'hospital2@goldenhour.demo', demoPassword);

    const sos = await req1.post('/api/incidents').send({
      lng: 83.3065,
      lat: 17.7285,
      emergencyType: 'STROKE',
      severity: 'CRITICAL',
    });
    const incId = sos.body.incident._id;
    const accRes = await driver1.post(`/api/incidents/${incId}/accept`);
    expect(accRes.status).toBe(200);

    // Request hospital 1, hospital 1 declines
    const reqH1 = await driver1
      .post(`/api/incidents/${incId}/hospital-request`)
      .send({ hospitalId: hospitals[0]._id.toString(), bedType: 'ICU' });
    expect(reqH1.status).toBe(200);
    expect(reqH1.body.incident.hospitalStatus).toBe('REQUESTED');

    const decH1 = await hosp1
      .post(`/api/incidents/${incId}/hospital-respond`)
      .send({ decision: 'DECLINE' });
    expect(decH1.status).toBe(200);
    expect(decH1.body.incident.declinedHospitalIds).toContain(hospitals[0]._id.toString());
    expect(decH1.body.incident.hospitalStatus).toBe('REQUESTED');
    expect(decH1.body.incident.requestedHospitalId._id).not.toBe(hospitals[0]._id.toString());

    // Request hospital 2, hospital 2 accepts -> freeIcuBeds decrements by 1
    const beforeIcu = (await Hospital.findById(hospitals[1]._id)).freeIcuBeds;
    await driver1
      .post(`/api/incidents/${incId}/hospital-request`)
      .send({ hospitalId: hospitals[1]._id.toString(), bedType: 'ICU' });

    const accH2 = await hosp2
      .post(`/api/incidents/${incId}/hospital-respond`)
      .send({ decision: 'ACCEPT' });
    expect(accH2.status).toBe(200);
    expect(accH2.body.incident.hospitalStatus).toBe('ACCEPTED');
    expect(accH2.body.incident.assignedHospitalId._id).toBe(hospitals[1]._id.toString());

    const afterIcu = (await Hospital.findById(hospitals[1]._id)).freeIcuBeds;
    expect(afterIcu).toBe(beforeIcu - 1);
  });

  it('prevents hospital bed overbooking under concurrent accepts for the last free bed', async () => {
    const hosp1Id = hospitals[0]._id.toString();
    await Hospital.findByIdAndUpdate(hosp1Id, { $set: { freeBeds: 1, freeIcuBeds: 1 } });

    const { agent: req1 } = await loginAgent(app, 'requester@goldenhour.demo', demoPassword);
    const { agent: req2 } = await loginAgent(app, 'requester2@goldenhour.demo', demoPassword);
    const { agent: driver1 } = await loginAgent(app, 'driver1@goldenhour.demo', demoPassword);
    const { agent: driver2 } = await loginAgent(app, 'driver2@goldenhour.demo', demoPassword);
    const { agent: hosp1 } = await loginAgent(app, 'hospital1@goldenhour.demo', demoPassword);

    // Create two incidents near driver1 (Dwaraka Nagar) and driver2 (Siripuram) respectively
    const sos1 = await req1.post('/api/incidents').send({
      lng: 83.3065,
      lat: 17.7285,
      emergencyType: 'TRAUMA',
    });
    const sos2 = await req2.post('/api/incidents').send({
      lng: 83.316,
      lat: 17.722,
      emergencyType: 'TRAUMA',
    });

    const inc1Id = sos1.body.incident._id;
    const inc2Id = sos2.body.incident._id;

    // Accept by respective offered drivers
    const drivers = {
      [sos1.body.incident.offeredAmbulanceId.callSign]: null,
    };
    const d1Me = await driver1.get('/api/ambulances/me');
    const d1Call = d1Me.body.ambulance.callSign;
    const inc1Driver = sos1.body.incident.offeredAmbulanceId.callSign === d1Call ? driver1 : driver2;
    const inc2Driver = inc1Driver === driver1 ? driver2 : driver1;

    await inc1Driver.post(`/api/incidents/${inc1Id}/accept`);
    await inc2Driver.post(`/api/incidents/${inc2Id}/accept`);

    await inc1Driver
      .post(`/api/incidents/${inc1Id}/hospital-request`)
      .send({ hospitalId: hosp1Id, bedType: 'REGULAR' });
    await inc2Driver
      .post(`/api/incidents/${inc2Id}/hospital-request`)
      .send({ hospitalId: hosp1Id, bedType: 'REGULAR' });

    // Race two concurrent ACCEPT calls at Hospital 1 for its single remaining bed
    const [r1, r2] = await Promise.all([
      hosp1.post(`/api/incidents/${inc1Id}/hospital-respond`).send({ decision: 'ACCEPT' }),
      hosp1.post(`/api/incidents/${inc2Id}/hospital-respond`).send({ decision: 'ACCEPT' }),
    ]);

    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual([200, 409]);

    const finalHosp = await Hospital.findById(hosp1Id);
    expect(finalHosp.freeBeds).toBe(0);
    expect(finalHosp.freeBeds).toBeGreaterThanOrEqual(0);
  });

  it('rejects invalid capacity updates and cross-hospital edits', async () => {
    const { agent: hosp1 } = await loginAgent(app, 'hospital1@goldenhour.demo', demoPassword);

    const overTotal = await hosp1
      .patch(`/api/hospitals/${hospitals[0]._id}/capacity`)
      .send({ freeBeds: 999 });
    expect(overTotal.status).toBe(400);

    const crossEdit = await hosp1
      .patch(`/api/hospitals/${hospitals[1]._id}/capacity`)
      .send({ freeBeds: 2 });
    expect(crossEdit.status).toBe(403);
  });

  it('auto pre-alerts best hospital on ambulance assignment, handles timeout/decline reassignment, and handles NO_HOSPITAL', async () => {
    const { agent: req1 } = await loginAgent(app, 'requester@goldenhour.demo', demoPassword);
    const { agent: driver1 } = await loginAgent(app, 'driver1@goldenhour.demo', demoPassword);
    const { agent: hosp1 } = await loginAgent(app, 'hospital1@goldenhour.demo', demoPassword);
    const { agent: hosp2 } = await loginAgent(app, 'hospital2@goldenhour.demo', demoPassword);
    const { agent: hosp3 } = await loginAgent(app, 'hospital3@goldenhour.demo', demoPassword);
    const { agent: hosp4 } = await loginAgent(app, 'hospital4@goldenhour.demo', demoPassword);

    const sos = await req1.post('/api/incidents').send({
      lng: 83.3065,
      lat: 17.7285,
      emergencyType: 'CARDIAC',
      severity: 'CRITICAL',
    });
    const incId = sos.body.incident._id;

    // Driver accepts -> best suitable hospital automatically pre-alerted with DB expiry
    const acc = await driver1.post(`/api/incidents/${incId}/accept`);
    expect(acc.status).toBe(200);
    expect(acc.body.incident.hospitalStatus).toBe('REQUESTED');
    expect(acc.body.incident.requestedHospitalId).toBeTruthy();
    expect(acc.body.incident.hospitalOfferExpiresAt).toBeTruthy();

    const hospMap = new Map([
      [hospitals[0]._id.toString(), hosp1],
      [hospitals[1]._id.toString(), hosp2],
      [hospitals[2]._id.toString(), hosp3],
      [hospitals[3]._id.toString(), hosp4],
    ]);

    const firstHospId = acc.body.incident.requestedHospitalId._id;

    // Simulate pre-alert expiry in DB -> late accept fails and sweeps to next hospital
    await Incident.findByIdAndUpdate(incId, {
      $set: { hospitalOfferExpiresAt: new Date(Date.now() - 1000) },
    });
    const lateAccept = await hospMap
      .get(firstHospId)
      .post(`/api/incidents/${incId}/hospital-respond`)
      .send({ decision: 'ACCEPT' });
    expect(lateAccept.status).toBe(409);
    expect(lateAccept.body.error.code).toBe('HOSPITAL_REQUEST_EXPIRED');

    let refreshed = (await req1.get(`/api/incidents/${incId}`)).body.incident;
    expect(refreshed.hospitalStatus).toBe('REQUESTED');
    expect(refreshed.requestedHospitalId._id).not.toBe(firstHospId);

    // Decline remaining 3 hospitals -> transitions cleanly to NO_HOSPITAL
    for (let i = 0; i < 3; i += 1) {
      const targetId = refreshed.requestedHospitalId._id;
      const dec = await hospMap
        .get(targetId)
        .post(`/api/incidents/${incId}/hospital-respond`)
        .send({ decision: 'DECLINE' });
      expect(dec.status).toBe(200);
      refreshed = dec.body.incident;
    }

    expect(refreshed.hospitalStatus).toBe('NO_HOSPITAL');
    expect(refreshed.requestedHospitalId).toBeNull();
  });

  it('supports driver override with prior bed release, blocks duplicate reservation, and releases bed on cancel', async () => {
    const { agent: req1 } = await loginAgent(app, 'requester@goldenhour.demo', demoPassword);
    const { agent: driver1 } = await loginAgent(app, 'driver1@goldenhour.demo', demoPassword);
    const { agent: hosp1 } = await loginAgent(app, 'hospital1@goldenhour.demo', demoPassword);
    const { agent: hosp2 } = await loginAgent(app, 'hospital2@goldenhour.demo', demoPassword);

    const sos = await req1.post('/api/incidents').send({
      lng: 83.3065,
      lat: 17.7285,
      emergencyType: 'TRAUMA',
      severity: 'HIGH',
    });
    const incId = sos.body.incident._id;
    await driver1.post(`/api/incidents/${incId}/accept`);

    // Driver explicitly overrides to Hospital 1 (REGULAR bed)
    const ov1 = await driver1
      .post(`/api/incidents/${incId}/hospital-request`)
      .send({ hospitalId: hospitals[0]._id.toString(), bedType: 'REGULAR' });
    expect(ov1.status).toBe(200);

    const h1Before = (await Hospital.findById(hospitals[0]._id)).freeBeds;
    const accH1 = await hosp1
      .post(`/api/incidents/${incId}/hospital-respond`)
      .send({ decision: 'ACCEPT' });
    expect(accH1.status).toBe(200);
    expect((await Hospital.findById(hospitals[0]._id)).freeBeds).toBe(h1Before - 1);

    // Duplicate request to already-assigned Hospital 1 is rejected (no duplicate reservation)
    const dupReq = await driver1
      .post(`/api/incidents/${incId}/hospital-request`)
      .send({ hospitalId: hospitals[0]._id.toString(), bedType: 'REGULAR' });
    expect(dupReq.status).toBe(409);

    // Driver overrides to Hospital 2 (ICU) -> Hospital 1 bed is released
    const ov2 = await driver1
      .post(`/api/incidents/${incId}/hospital-request`)
      .send({ hospitalId: hospitals[1]._id.toString(), bedType: 'ICU' });
    expect(ov2.status).toBe(200);
    expect((await Hospital.findById(hospitals[0]._id)).freeBeds).toBe(h1Before);

    const h2IcuBefore = (await Hospital.findById(hospitals[1]._id)).freeIcuBeds;
    await hosp2.post(`/api/incidents/${incId}/hospital-respond`).send({ decision: 'ACCEPT' });
    expect((await Hospital.findById(hospitals[1]._id)).freeIcuBeds).toBe(h2IcuBefore - 1);

    // Cancelling incident releases Hospital 2's reserved ICU bed
    const cancelRes = await req1
      .patch(`/api/incidents/${incId}/status`)
      .send({ status: 'CANCELLED' });
    expect(cancelRes.status).toBe(200);
    expect((await Hospital.findById(hospitals[1]._id)).freeIcuBeds).toBe(h2IcuBefore);
  });

  it('recovers expired hospital pre-alerts via processExpiredHospitalRequests', async () => {
    const { agent: req1 } = await loginAgent(app, 'requester@goldenhour.demo', demoPassword);
    const { agent: driver1 } = await loginAgent(app, 'driver1@goldenhour.demo', demoPassword);

    const sos = await req1.post('/api/incidents').send({
      lng: 83.3065,
      lat: 17.7285,
      emergencyType: 'CARDIAC',
      severity: 'CRITICAL',
    });
    const incId = sos.body.incident._id;
    const acc = await driver1.post(`/api/incidents/${incId}/accept`);
    const firstHospId = acc.body.incident.requestedHospitalId._id;

    await Incident.findByIdAndUpdate(incId, {
      $set: { hospitalOfferExpiresAt: new Date(Date.now() - 2000) },
    });

    await processExpiredHospitalRequests();

    const updated = (await req1.get(`/api/incidents/${incId}`)).body.incident;
    expect(updated.hospitalStatus).toBe('REQUESTED');
    expect(updated.requestedHospitalId._id).not.toBe(firstHospId);
  });

  it('clears pending hospital pre-alert on HANDED_OVER and excludes inactive incidents from /api/hospitals/me', async () => {
    const { agent: req1 } = await loginAgent(app, 'requester@goldenhour.demo', demoPassword);
    const { agent: driver1 } = await loginAgent(app, 'driver1@goldenhour.demo', demoPassword);
    const { agent: hosp1 } = await loginAgent(app, 'hospital1@goldenhour.demo', demoPassword);

    const sos = await req1.post('/api/incidents').send({
      lng: 83.3065,
      lat: 17.7285,
      emergencyType: 'CARDIAC',
      severity: 'HIGH',
    });
    const incId = sos.body.incident._id;
    const acc = await driver1.post(`/api/incidents/${incId}/accept`);
    expect(acc.body.incident.hospitalStatus).toBe('REQUESTED');

    // Driver completes full flow without hospital ever responding
    await driver1.patch(`/api/incidents/${incId}/status`).send({ status: 'ARRIVED' });
    await driver1.patch(`/api/incidents/${incId}/status`).send({ status: 'TRANSPORTING' });
    const ho = await driver1.patch(`/api/incidents/${incId}/status`).send({ status: 'HANDED_OVER' });
    expect(ho.status).toBe(200);
    expect(ho.body.incident.hospitalStatus).toBe('NONE');

    const hospMe = await hosp1.get('/api/hospitals/me');
    expect(hospMe.status).toBe(200);
    expect(hospMe.body.incidents.some((i) => i._id === incId)).toBe(false);
  });
});
