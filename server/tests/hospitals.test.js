import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { setupTestEnv, teardownTestEnv, loginAgent } from './helpers/testSetup.js';
import { seedDatabase } from '../src/seed/seedData.js';
import { Hospital } from '../src/models/index.js';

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
    expect(decH1.body.incident.hospitalStatus).toBe('DECLINED');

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
});
