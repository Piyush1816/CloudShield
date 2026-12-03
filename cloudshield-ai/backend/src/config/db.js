import pg from 'pg';
import crypto from 'crypto';
import { newDb } from 'pg-mem';
import { config } from './env.js';

const { Pool } = pg;

let pool = null;
let dbMode = 'uninitialized';

function createPgMemPool() {
  const mem = newDb({
    autoCreateForeignKeyIndices: true,
    noAstCoverageCheck: true,
  });
  mem.public.registerFunction({
    name: 'gen_random_uuid',
    returns: mem.public.getType('uuid'),
    impure: true,
    implementation: () => crypto.randomUUID(),
  });
  const adapter = mem.adapters.createPg();
  return new adapter.Pool();
}

export function initPool({ forceMemory = false } = {}) {
  if (pool && !forceMemory) return pool;

  if (!forceMemory && config.databaseUrl) {
    const isNeon = config.databaseUrl.includes('neon.tech') || config.databaseUrl.includes('sslmode=require');
    pool = new Pool({
      connectionString: config.databaseUrl,
      ssl: isNeon || config.nodeEnv === 'production' ? { rejectUnauthorized: false } : undefined,
      max: 15,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 10000,
    });
    dbMode = isNeon ? 'neon-postgres' : 'postgres';
  } else if (forceMemory || config.allowLocalDemoDb || config.nodeEnv === 'test') {
    pool = createPgMemPool();
    dbMode = config.nodeEnv === 'test' ? 'test-pg-mem' : 'local-pg-mem-demo';
  } else {
    throw new Error('DATABASE_URL is required when ALLOW_LOCAL_DEMO_DB is false.');
  }

  return pool;
}

export function getPool() {
  if (!pool) return initPool();
  return pool;
}

export async function query(text, params = []) {
  const activePool = getPool();
  return activePool.query(text, params);
}

export async function withTransaction(callback) {
  const activePool = getPool();
  const client = await activePool.connect();
  try {
    await client.query('BEGIN');
    const result = await callback(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // Ignore rollback errors if connection already closed
    }
    throw err;
  } finally {
    client.release();
  }
}

export function getDbStatus() {
  return {
    mode: dbMode,
    isLiveNeon: dbMode === 'neon-postgres',
    isDemoDatabase: dbMode === 'local-pg-mem-demo' || dbMode === 'test-pg-mem',
    label:
      dbMode === 'neon-postgres'
        ? 'Connected to Neon Serverless PostgreSQL'
        : dbMode === 'postgres'
          ? 'Connected to PostgreSQL'
          : 'Local In-Memory PostgreSQL Demo Engine (Configure DATABASE_URL for Neon persistence)',
  };
}

export async function resetMemoryPool() {
  if (pool && typeof pool.end === 'function') {
    try {
      await pool.end();
    } catch {
      // ignore
    }
  }
  pool = null;
  return initPool({ forceMemory: true });
}
