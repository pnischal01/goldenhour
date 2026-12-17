import crypto from 'node:crypto';
import express from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import {
  Incident,
  IncidentEvent,
  EMERGENCY_TYPES,
  AGE_GROUPS,
  CONSCIOUSNESS_LEVELS,
  BREATHING_STATUSES,
  ACTIVE_INCIDENT_STATUSES,
} from '../models/index.js';
import {
  GUEST_COOKIE_NAME,
  authenticateGuestToken,
  setGuestCookie,
  signGuestToken,
} from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { AppError } from '../utils/errors.js';
import {
  computeIncidentEta,
  createSosIncident,
  getPopulatedIncident,
} from '../services/dispatchService.js';
import { sanitizeIncidentForUser } from '../utils/authorization.js';
import { env } from '../config/env.js';

const guestSosSchema = z.object({
  lng: z.number().finite().min(-180).max(180),
  lat: z.number().finite().min(-90).max(90),
  emergencyType: z.enum(EMERGENCY_TYPES),
  severity: z.enum(['CRITICAL', 'HIGH', 'MODERATE']).optional().default('HIGH'),
  notes: z.string().trim().max(500).optional().default(''),
  address: z.string().trim().max(250).optional().default(''),
  guestKey: z.string().trim().max(120).optional().default(''),
  patientDetails: z
    .object({
      ageGroup: z.enum(AGE_GROUPS).optional(),
      consciousness: z.enum(CONSCIOUSNESS_LEVELS).optional(),
      breathing: z.enum(BREATHING_STATUSES).optional(),
    })
    .optional(),
});

export function createGuestRouter() {
  const router = express.Router();

  const guestSosLimiter = rateLimit({
    windowMs: 10 * 60 * 1000,
    max: () => Number(process.env.GUEST_SOS_RATE_LIMIT || (env.nodeEnv === 'test' ? 100 : 5)),
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      error: {
        message: 'Too many guest SOS requests from this connection. Please wait before trying again.',
        code: 'RATE_LIMITED',
      },
    },
  });

  router.post('/sos', guestSosLimiter, validateBody(guestSosSchema), async (req, res, next) => {
    try {
      // Check if an existing guest cookie already points to an active incident
      const existingToken = req.cookies?.[GUEST_COOKIE_NAME] || req.headers['x-guest-token'];
      const existingGuest = authenticateGuestToken(existingToken);
      if (existingGuest) {
        const activeFromToken = await Incident.findOne({
          _id: existingGuest.guestIncidentId,
          status: { $in: ACTIVE_INCIDENT_STATUSES },
        });
        if (activeFromToken) {
          throw new AppError(
            'An active guest SOS is already in progress',
            409,
            'ACTIVE_INCIDENT_EXISTS',
            { activeIncidentId: activeFromToken._id.toString() }
          );
        }
      }

      const { guestKey, ...sosBody } = req.validatedBody;
      const rawIdentifier = `${req.ip || 'unknown'}:${guestKey || 'browser'}`;
      const guestKeyHash = crypto.createHash('sha256').update(rawIdentifier).digest('hex');

      const incident = await createSosIncident({
        requesterId: null,
        isGuest: true,
        guestKeyHash,
        ...sosBody,
      });

      const guestToken = signGuestToken(incident._id.toString());
      setGuestCookie(res, guestToken);

      const guestUser = {
        role: 'guest',
        guestIncidentId: incident._id.toString(),
      };

      return res.status(201).json({
        incident: sanitizeIncidentForUser(incident, guestUser),
        eta: await computeIncidentEta(incident),
        guestScope: {
          incidentId: incident._id.toString(),
          expiresInSeconds: 7200,
        },
      });
    } catch (err) {
      return next(err);
    }
  });

  router.get('/sos/active', async (req, res, next) => {
    try {
      const token = req.cookies?.[GUEST_COOKIE_NAME] || req.headers['x-guest-token'];
      const guestUser = authenticateGuestToken(token);
      if (!guestUser) {
        return res.json({ incident: null, eta: null, events: [] });
      }

      const incident = await getPopulatedIncident(guestUser.guestIncidentId);
      if (!incident) {
        return res.json({ incident: null, eta: null, events: [] });
      }

      const events = await IncidentEvent.find({ incidentId: incident._id }).sort({ createdAt: 1 });
      return res.json({
        incident: sanitizeIncidentForUser(incident, guestUser),
        eta: await computeIncidentEta(incident),
        events,
      });
    } catch (err) {
      return next(err);
    }
  });

  return router;
}

export default createGuestRouter;
