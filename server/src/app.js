import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { env } from './config/env.js';
import authRoutes from './routes/auth.js';
import incidentRoutes from './routes/incidents.js';
import ambulanceRoutes from './routes/ambulances.js';
import hospitalRoutes from './routes/hospitals.js';
import adminRoutes from './routes/admin.js';
import createGuestRouter from './routes/guest.js';
import { notFoundHandler } from './utils/errors.js';
import { errorHandler } from './middleware/errorHandler.js';

export function createApp() {
  const app = express();

  app.set('trust proxy', 1);

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    })
  );

  app.use(
    cors({
      origin: env.clientUrl,
      credentials: true,
    })
  );

  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());

  app.get('/api/health', (_req, res) => {
    const isProd = process.env.NODE_ENV === 'production';
    res.json({
      ok: true,
      service: 'goldenhour',
      simulation: true,
      demoModeEnabled: !isProd,
      disclaimer: 'Simulation prototype only — not a real emergency service.',
    });
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/guest', createGuestRouter());
  app.use('/api/incidents', incidentRoutes);
  app.use('/api/ambulances', ambulanceRoutes);
  app.use('/api/hospitals', hospitalRoutes);
  app.use('/api/admin', adminRoutes);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
