import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import crypto from 'crypto';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '../../..');

// Load root .env if present, then backend/.env
dotenv.config({ path: path.join(rootDir, '.env') });
dotenv.config({ path: path.join(rootDir, 'backend', '.env') });

const nodeEnv = process.env.NODE_ENV || 'development';

if (nodeEnv === 'production' && !process.env.JWT_SECRET) {
  throw new Error('FATAL: JWT_SECRET environment variable must be set in production.');
}

// Ephemeral dev fallback when JWT_SECRET is omitted in development/test only
const devFallbackSecret = process.env.JWT_SECRET || crypto.createHash('sha256').update(`cloudshield-dev-${process.pid}`).digest('hex');

export const config = {
  rootDir,
  nodeEnv,
  port: Number(process.env.PORT || 5000),
  databaseUrl: process.env.DATABASE_URL || '',
  allowLocalDemoDb: process.env.ALLOW_LOCAL_DEMO_DB !== 'false',
  jwtSecret: process.env.JWT_SECRET || devFallbackSecret,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  geminiApiKey: process.env.GEMINI_API_KEY || '',
  geminiModel: process.env.GEMINI_MODEL || 'gemini-2.5-flash',
  awsRegion: process.env.AWS_REGION || 'us-east-1',
  awsDemoMode: process.env.AWS_DEMO_MODE !== 'false',
  awsExternalIdPrefix: process.env.AWS_EXTERNAL_ID_PREFIX || 'cloudshield-ext',
  frontendUrl: process.env.FRONTEND_URL || 'http://localhost:5173',
  rateLimitWindowMs: Number(process.env.RATE_LIMIT_WINDOW_MS || 15 * 60 * 1000),
  rateLimitMax: Number(process.env.RATE_LIMIT_MAX || 500),
};
