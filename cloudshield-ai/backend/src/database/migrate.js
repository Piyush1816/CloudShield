import fs from 'fs';
import path from 'path';
import { pathToFileURL } from 'url';
import { config } from '../config/env.js';
import { getPool, query, getDbStatus } from '../config/db.js';

export async function runMigrations() {
  getPool();
  const migrationsDir = path.join(config.rootDir, 'database', 'migrations');
  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  // Ensure schema_migrations exists before querying it
  await query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id SERIAL PRIMARY KEY,
      filename TEXT NOT NULL UNIQUE,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  const appliedRes = await query('SELECT filename FROM schema_migrations');
  const appliedSet = new Set(appliedRes.rows.map((r) => r.filename));

  const newlyApplied = [];
  for (const file of files) {
    if (appliedSet.has(file)) continue;
    const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
    await query(sql);
    await query('INSERT INTO schema_migrations (filename) VALUES ($1) ON CONFLICT (filename) DO NOTHING', [file]);
    newlyApplied.push(file);
  }

  return {
    status: getDbStatus(),
    applied: newlyApplied,
    totalFiles: files.length,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runMigrations()
    .then((res) => {
      console.log('Migrations complete:', JSON.stringify(res, null, 2));
      process.exit(0);
    })
    .catch((err) => {
      console.error('Migration failed:', err);
      process.exit(1);
    });
}
