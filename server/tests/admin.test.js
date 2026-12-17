import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { setupTestEnv, teardownTestEnv, loginAgent } from './helpers/testSetup.js';
import { seedDatabase } from '../src/seed/seedData.js';

describe('Phase 5: Admin Dashboard & Aggregation Pipelines', () => {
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

  it('denies non-admin roles access to /api/admin endpoints', async () => {
    const { agent: req1 } = await loginAgent(app, 'requester@goldenhour.demo', demoPassword);
    const { agent: driver1 } = await loginAgent(app, 'driver1@goldenhour.demo', demoPassword);

    expect((await req1.get('/api/admin/analytics')).status).toBe(403);
    expect((await driver1.get('/api/admin/incidents')).status).toBe(403);
  });

  it('returns aggregated status counts, response times, hotspots, and filtered incidents', async () => {
    const { agent: admin } = await loginAgent(app, 'admin@goldenhour.demo', demoPassword);

    const ana = await admin.get('/api/admin/analytics');
    expect(ana.status).toBe(200);
    expect(ana.body.responseTimes.totalIncidents).toBe(4);
    expect(ana.body.responseTimes.avgDispatchAcceptSec).toBeGreaterThan(0);
    expect(ana.body.responseTimes.avgTotalHandoverSec).toBeGreaterThan(0);
    expect(ana.body.statusCounts.some((s) => s.status === 'HANDED_OVER' && s.count === 3)).toBe(true);
    expect(ana.body.hotspots.length).toBeGreaterThan(0);
    expect(ana.body.hospitalTotals.totalHospitals).toBe(4);

    const filtered = await admin.get('/api/admin/incidents?status=HANDED_OVER');
    expect(filtered.status).toBe(200);
    expect(filtered.body.incidents.length).toBe(3);

    const fleet = await admin.get('/api/admin/fleet');
    expect(fleet.status).toBe(200);
    expect(fleet.body.ambulances.length).toBe(4);
    expect(fleet.body.hospitals.length).toBe(4);
  });
});
