import http from 'node:http';
import { env } from './config/env.js';
import { connectDatabase, disconnectDatabase } from './config/db.js';
import { seedDatabase } from './seed/seedData.js';
import { createApp } from './app.js';
import { attachSocketServer } from './realtime/socket.js';
import { startDispatchSweeper, stopDispatchSweeper } from './services/dispatchService.js';

async function start() {
  const { isInMemory } = await connectDatabase();
  if (isInMemory) {
    console.log('[db] Connected to in-memory MongoDB replica set');
    await seedDatabase({ force: false, silent: false });
  } else {
    console.log('[db] Connected to configured MONGODB_URI');
    await seedDatabase({ force: false, silent: false });
  }

  const app = createApp();
  const server = http.createServer(app);
  attachSocketServer(server);

  startDispatchSweeper();

  server.listen(env.port, () => {
    console.log(`[server] GoldenHour API listening on http://localhost:${env.port}`);
  });

  const shutdown = async () => {
    console.log('\n[server] Shutting down gracefully...');
    stopDispatchSweeper();
    server.close(async () => {
      await disconnectDatabase();
      process.exit(0);
    });
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

start().catch((err) => {
  console.error('[server] Fatal startup error:', err);
  process.exit(1);
});
