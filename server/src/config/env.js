import dotenv from 'dotenv';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootEnvPath = path.resolve(__dirname, '../../../.env');

dotenv.config({ path: rootEnvPath });
dotenv.config();

const isProduction = process.env.NODE_ENV === 'production';

if (isProduction && !process.env.JWT_SECRET) {
  throw new Error('JWT_SECRET must be set in production');
}

export const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  isProduction,
  port: Number(process.env.PORT || 4000),
  clientUrl: process.env.CLIENT_URL || 'http://localhost:5173',
  mongodbUri: process.env.MONGODB_URI?.trim() || '',
  jwtSecret:
    process.env.JWT_SECRET?.trim() || crypto.randomBytes(32).toString('hex'),
  cookieSecure: process.env.COOKIE_SECURE === 'true',
  demoPassword: process.env.DEMO_PASSWORD?.trim() || '',
  offerTimeoutMs: Number(process.env.OFFER_TIMEOUT_MS || 20000),
  hospitalOfferTimeoutMs: Number(process.env.HOSPITAL_OFFER_TIMEOUT_MS || 20000),
  osrmUrl:
    process.env.OSRM_URL !== undefined
      ? process.env.OSRM_URL.trim()
      : process.env.NODE_ENV === 'test'
      ? ''
      : 'https://router.project-osrm.org',
  osrmTimeoutMs: Number(process.env.OSRM_TIMEOUT_MS || 2500),
  osrmMinIntervalMs: Number(process.env.OSRM_MIN_INTERVAL_MS || 1100),
  osrmCacheTtlMs: Number(process.env.OSRM_CACHE_TTL_MS || 30000),
  maxDispatchRetries: Number(process.env.MAX_DISPATCH_RETRIES || 3),
};
