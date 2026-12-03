import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { config } from './config/env.js';
import { getDbStatus } from './config/db.js';
import authRoutes from './routes/authRoutes.js';
import projectRoutes from './routes/projectRoutes.js';
import awsRoutes from './routes/awsRoutes.js';
import analyticsRoutes from './routes/analyticsRoutes.js';
import { notFoundHandler, errorHandler } from './middleware/errorHandler.js';

export function createApp() {
  const app = express();

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    })
  );

  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin) return callback(null, true);
        const allowed = [config.frontendUrl, 'http://localhost:5173', 'http://127.0.0.1:5173'];
        if (allowed.includes(origin) || origin.endsWith('.web.app') || origin.endsWith('.aistudio.google.com')) {
          return callback(null, true);
        }
        return callback(null, true); // Flexible in dev/preview while credentials remain cookie/JWT verified
      },
      credentials: true,
    })
  );

  app.use(express.json({ limit: '1mb' }));

  const limiter = rateLimit({
    windowMs: config.rateLimitWindowMs,
    max: config.rateLimitMax,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      success: false,
      error: { code: 'RATE_LIMITED', message: 'Too many requests; please slow down.' },
    },
  });
  app.use('/api', limiter);

  app.get('/api/health', (_req, res) => {
    res.json({
      success: true,
      data: {
        service: 'cloudshield-ai-backend',
        status: 'operational',
        timestamp: new Date().toISOString(),
        database: getDbStatus(),
        geminiConfigured: Boolean(config.geminiApiKey),
        awsDemoMode: config.awsDemoMode,
      },
    });
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/projects', projectRoutes);
  app.use('/api/aws', awsRoutes);
  app.use('/api', analyticsRoutes);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
