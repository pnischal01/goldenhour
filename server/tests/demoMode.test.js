import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { setupTestEnv, teardownTestEnv, loginAgent } from './helpers/testSetup.js';
import { seedDatabase } from '../src/seed/seedData.js';
import { Ambulance, Hospital } from '../src/models/index.js';

describe('Phase 7: Admin-Only Guided Demo Mode', () => {
  let app;
  let demoPassword;
  const origNodeEnv = process.env.NODE_ENV;

  beforeAll(async () => {
    const env = await setupTestEnv();
    app = env.app;
    demoPassword = env.seed.password;
  });

  afterAll(async () => {
    process.env.NODE_ENV = origNodeEnv;
    await teardownTestEnv();
  });

  beforeEach(async () => {
    process.env.NODE_ENV = 'test';
    const seed = await seedDatabase({ force: true, silent: true });
    demoPassword = seed.password;
  });

  it('denies non-admin roles from running demo mode', async () => {
    const { agent: req1 } = await loginAgent(app, 'requester@goldenhour.demo', demoPassword);
    const { agent: drv1 } = await loginAgent(app, 'driver1@goldenhour.demo', demoPassword);
    const { agent: hosp1 } = await loginAgent(app, 'hospital1@goldenhour.demo', demoPassword);

    expect((await req1.post('/api/admin/demo/run')).status).toBe(403);
    expect((await drv1.post('/api/admin/demo/run')).status).toBe(403);
    expect((await hosp1.post('/api/admin/demo/run')).status).toBe(403);
  });

  it('disables demo mode in production', async () => {
    const { agent: admin } = await loginAgent(app, 'admin@goldenhour.demo', demoPassword);
    process.env.NODE_ENV = 'production';

    const health = await admin.get('/api/health');
    expect(health.body.demoModeEnabled).toBe(false);

    const runRes = await admin.post('/api/admin/demo/run');
    expect(runRes.status).toBe(403);
    expect(runRes.body.error.code).toBe('DEMO_DISABLED');
  });

  it('executes full guided demo scenario using only tagged demo data without touching live fleet', async () => {
    const { agent: admin } = await loginAgent(app, 'admin@goldenhour.demo', demoPassword);

    const res = await admin.post('/api/admin/demo/run');
    expect(res.status).toBe(201);
    expect(res.body.incident.isDemo).toBe(true);
    expect(res.body.incident.status).toBe('HANDED_OVER');
    expect(res.body.incident.hospitalStatus).toBe('ACCEPTED');
    expect(res.body.steps.map((s) => s.step)).toEqual([
      'SOS_AND_FIRST_OFFER',
      'IGNORED_OFFER_REASSIGNED',
      'ASSIGNED_AND_PREALERTED',
      'HOSPITAL_ACCEPTED',
      'HANDED_OVER',
    ]);

    const eventTypes = res.body.events.map((e) => e.eventType);
    expect(eventTypes).toContain('OFFER_SENT');
    expect(eventTypes).toContain('OFFER_EXPIRED');
    expect(eventTypes).toContain('OFFER_ACCEPTED');
    expect(eventTypes).toContain('HOSPITAL_ACCEPTED');

    // Non-demo seeded ambulances and hospitals remain untouched
    const realAmbs = await Ambulance.find({ isDemo: { $ne: true } });
    expect(realAmbs).toHaveLength(4);
    expect(realAmbs.every((a) => a.status === 'AVAILABLE')).toBe(true);

    const realHosps = await Hospital.find({ isDemo: { $ne: true } });
    expect(realHosps).toHaveLength(4);
  });
});
