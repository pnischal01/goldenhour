import { connectDatabase, disconnectDatabase } from '../config/db.js';
import { seedDatabase } from './seedData.js';

async function main() {
  const { isInMemory } = await connectDatabase();
  if (isInMemory) {
    console.log(
      '[seed] MONGODB_URI is empty; seeded ephemeral in-memory replica set. Note: in-memory DB stops when this script exits; start `npm run dev` to auto-seed the live dev instance.'
    );
  }
  await seedDatabase({ force: true, silent: false });
  await disconnectDatabase();
}

main().catch((err) => {
  console.error('[seed] Failed:', err);
  process.exit(1);
});
