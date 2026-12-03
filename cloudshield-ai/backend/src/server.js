import { config } from './config/env.js';
import { getDbStatus } from './config/db.js';
import { runMigrations } from './database/migrate.js';
import { seedDemoDatabase } from './database/seed.js';
import { createApp } from './app.js';

async function startServer() {
  await runMigrations();
  await seedDemoDatabase();

  const app = createApp();
  app.listen(config.port, () => {
    const dbStatus = getDbStatus();
    console.log(`CloudShield AI Backend listening on http://localhost:${config.port}`);
    console.log(`Database mode: ${dbStatus.label}`);
    console.log(`Gemini AI configured: ${Boolean(config.geminiApiKey)}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start CloudShield AI backend:', err);
  process.exit(1);
});
