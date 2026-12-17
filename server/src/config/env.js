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
};
