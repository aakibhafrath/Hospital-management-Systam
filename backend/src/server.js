import app from './app.js';
import { env } from './config/env.js';
import { initDb } from './db/index.js';
import { runMigrations } from './db/migrate.js';
import { seedDatabase } from './db/seed.js';

async function bootstrap() {
  await initDb();
  await runMigrations();
  await seedDatabase();
  app.listen(env.port, () => {
    console.log(`MedCore HMS Backend API running on http://localhost:${env.port}`);
  });
}

bootstrap().catch((err) => {
  console.error('Failed to start HMS server:', err);
  process.exit(1);
});
