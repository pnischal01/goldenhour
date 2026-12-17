import request from 'supertest';
import { connectDatabase, disconnectDatabase } from '../../src/config/db.js';
import { seedDatabase } from '../../src/seed/seedData.js';
import { createApp } from '../../src/app.js';

export async function setupTestEnv() {
  process.env.NODE_ENV = 'test';
  await connectDatabase({ uri: '' });
  const seed = await seedDatabase({ force: true, silent: true });
  const app = createApp();
  return { app, seed };
}

export async function teardownTestEnv() {
  await disconnectDatabase();
}

export async function loginAgent(app, email, password) {
  const agent = request.agent(app);
  const res = await agent.post('/api/auth/login').send({ email, password });
  if (res.status !== 200) {
    throw new Error(`Login failed for ${email}: ${res.status} ${JSON.stringify(res.body)}`);
  }
  return { agent, user: res.body.user };
}
