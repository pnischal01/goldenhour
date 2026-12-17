import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import { setupTestEnv, teardownTestEnv, loginAgent } from './helpers/testSetup.js';
import { seedDatabase } from '../src/seed/seedData.js';

describe('Phase 1: Auth, Security & Role Access', () => {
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

  it('registers a new user and forces role=requester even if role=admin is supplied', async () => {
    const agent = request.agent(app);
    const res = await agent.post('/api/auth/register').send({
      name: 'Taylor Citizen',
      email: 'taylor@example.com',
      password: 'Password123!',
      role: 'admin',
    });

    expect(res.status).toBe(201);
    expect(res.body.user.email).toBe('taylor@example.com');
    expect(res.body.user.role).toBe('requester');
    expect(res.body.user.passwordHash).toBeUndefined();

    const cookies = res.headers['set-cookie'];
    expect(cookies).toBeDefined();
    expect(cookies[0]).toContain('HttpOnly');
    expect(cookies[0]).toContain('SameSite=Lax');

    const meRes = await agent.get('/api/auth/me');
    expect(meRes.status).toBe(200);
    expect(meRes.body.user.email).toBe('taylor@example.com');
    expect(meRes.body.user.role).toBe('requester');
  });

  it('rejects duplicate email registration with 409', async () => {
    const res = await request(app).post('/api/auth/register').send({
      name: 'Duplicate',
      email: 'requester@goldenhour.demo',
      password: 'Password123!',
    });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('EMAIL_EXISTS');
  });

  it('rejects invalid input on register and login with 400', async () => {
    const badReg = await request(app).post('/api/auth/register').send({
      name: 'A',
      email: 'not-an-email',
      password: '123',
    });
    expect(badReg.status).toBe(400);
    expect(badReg.body.error.code).toBe('VALIDATION_ERROR');

    const badLogin = await request(app).post('/api/auth/login').send({
      email: 'bad',
      password: '',
    });
    expect(badLogin.status).toBe(400);
  });

  it('logs in seeded accounts, verifies /me, and logs out clearing cookie', async () => {
    const { agent, user } = await loginAgent(app, 'driver1@goldenhour.demo', demoPassword);
    expect(user.role).toBe('driver');

    const me = await agent.get('/api/auth/me');
    expect(me.status).toBe(200);
    expect(me.body.user.role).toBe('driver');

    const logout = await agent.post('/api/auth/logout');
    expect(logout.status).toBe(200);

    const meAfter = await agent.get('/api/auth/me');
    expect(meAfter.status).toBe(401);
  });

  it('rejects unauthenticated /api/auth/me with 401 and sets helmet headers', async () => {
    const res = await request(app).get('/api/auth/me');
    expect(res.status).toBe(401);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
  });

  it('rejects wrong password with 401', async () => {
    const res = await request(app).post('/api/auth/login').send({
      email: 'admin@goldenhour.demo',
      password: 'wrong-password-123',
    });
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('INVALID_CREDENTIALS');
  });
});
