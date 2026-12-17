import express from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import {
  Incident,
  IncidentEvent,
  Ambulance,
  ACTIVE_INCIDENT_STATUSES,
  EMERGENCY_TYPES,
  INCIDENT_STATUSES,
  AGE_GROUPS,
  CONSCIOUSNESS_LEVELS,
  BREATHING_STATUSES,
} from '../models/index.js';
import { requireAuth, requireAuthOrGuest, requireRole } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { AppError } from '../utils/errors.js';
import { canAccessIncident, sanitizeIncidentForUser } from '../utils/authorization.js';
import {
  createSosIncident,
  acceptOffer,
  declineOffer,
  transitionIncidentStatus,
  getPopulatedIncident,
  computeIncidentEta,
} from '../services/dispatchService.js';
import {
  requestHospitalBed,
  respondToHospitalRequest,
} from '../services/hospitalService.js';
import { env } from '../config/env.js';

const router = express.Router();

const sosLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: env.nodeEnv === 'test' ? 500 : 15,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: {
      message: 'Too many SOS requests, please wait a moment.',
      code: 'RATE_LIMITED',
    },
  },
});

const createSosSchema = z.object({
  lng: z.number().finite().min(-180).max(180),
  lat: z.number().finite().min(-90).max(90),
  emergencyType: z.enum(EMERGENCY_TYPES),
  severity: z.enum(['CRITICAL', 'HIGH', 'MODERATE']).optional().default('HIGH'),
  notes: z.string().trim().max(500).optional().default(''),
  address: z.string().trim().max(250).optional().default(''),
  patientDetails: z
    .object({
      ageGroup: z.enum(AGE_GROUPS).optional(),
      consciousness: z.enum(CONSCIOUSNESS_LEVELS).optional(),
      breathing: z.enum(BREATHING_STATUSES).optional(),
    })
    .optional(),
});

const statusUpdateSchema = z.object({
  status: z.enum(INCIDENT_STATUSES),
});

const hospitalRequestSchema = z.object({
  hospitalId: z.string().min(1),
  bedType: z.enum(['REGULAR', 'ICU']).optional().default('REGULAR'),
});

const hospitalRespondSchema = z.object({
  decision: z.enum(['ACCEPT', 'DECLINE']),
});

async function computeIncidentEtaSafe(incident) {
  return computeIncidentEta(incident);
}

router.post(
  '/',
  requireAuth,
  requireRole('requester'),
  sosLimiter,
  validateBody(createSosSchema),
  async (req, res, next) => {
    try {
      const incident = await createSosIncident({
        requesterId: req.user._id,
        ...req.validatedBody,
      });
      return res.status(201).json({
        incident: sanitizeIncidentForUser(incident, req.user),
        eta: await computeIncidentEtaSafe(incident),
      });
    } catch (err) {
      return next(err);
    }
  }
);

router.get('/active', requireAuth, async (req, res, next) => {
  try {
    if (req.user.role === 'requester') {
      const active = await Incident.findOne({
        requesterId: req.user._id,
        status: { $in: ACTIVE_INCIDENT_STATUSES },
      }).select('_id');

      const populated = active ? await getPopulatedIncident(active._id) : null;
      const recent = await Incident.find({ requesterId: req.user._id })
        .sort({ createdAt: -1 })
        .limit(5)
        .populate('assignedAmbulanceId', 'callSign vehicleType')
        .populate('assignedHospitalId', 'name');

      return res.json({
        incident: sanitizeIncidentForUser(populated, req.user),
        eta: populated ? await computeIncidentEtaSafe(populated) : null,
        recent,
      });
    }

    if (req.user.role === 'driver') {
      if (!req.user.ambulanceId) {
        return res.json({ ambulance: null, incident: null, eta: null });
      }
      const ambulance = await Ambulance.findById(req.user.ambulanceId);
      const active = await Incident.findOne({
        $or: [
          { offeredAmbulanceId: req.user.ambulanceId, status: 'OFFERED' },
          {
            assignedAmbulanceId: req.user.ambulanceId,
            status: { $in: ['ASSIGNED', 'ARRIVED', 'TRANSPORTING'] },
          },
        ],
      }).select('_id');

      const populated = active ? await getPopulatedIncident(active._id) : null;
      return res.json({
        ambulance,
        incident: sanitizeIncidentForUser(populated, req.user),
        eta: populated ? await computeIncidentEtaSafe(populated) : null,
      });
    }

    if (req.user.role === 'hospital') {
      if (!req.user.hospitalId) {
        return res.json({ incidents: [] });
      }
      const incidents = await Incident.find({
        status: { $in: ACTIVE_INCIDENT_STATUSES },
        $or: [
          { requestedHospitalId: req.user.hospitalId, hospitalStatus: 'REQUESTED' },
          { assignedHospitalId: req.user.hospitalId },
        ],
      })
        .sort({ createdAt: -1 })
        .populate('assignedAmbulanceId', 'callSign vehicleType location')
        .populate('requesterId', 'name phone');

      return res.json({
        incidents: incidents.map((i) => sanitizeIncidentForUser(i, req.user)),
      });
    }

    // Admin
    const incidents = await Incident.find({ status: { $in: ACTIVE_INCIDENT_STATUSES } })
      .sort({ createdAt: -1 })
      .populate('assignedAmbulanceId', 'callSign vehicleType status location')
      .populate('assignedHospitalId', 'name');
    return res.json({ incidents });
  } catch (err) {
    return next(err);
  }
});

router.get('/:id', requireAuthOrGuest, async (req, res, next) => {
  try {
    const incident = await getPopulatedIncident(req.params.id);
    if (!incident) {
      throw new AppError('Incident not found', 404, 'INCIDENT_NOT_FOUND');
    }
    if (!canAccessIncident(req.user, incident)) {
      throw new AppError('You are not authorized to view this incident', 403, 'FORBIDDEN');
    }
    const events = await IncidentEvent.find({ incidentId: incident._id }).sort({ createdAt: 1 });
    return res.json({
      incident: sanitizeIncidentForUser(incident, req.user),
      eta: await computeIncidentEtaSafe(incident),
      events,
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/:id/accept', requireAuth, requireRole('driver'), async (req, res, next) => {
  try {
    const incident = await acceptOffer({
      incidentId: req.params.id,
      driverUser: req.user,
    });
    return res.json({
      incident: sanitizeIncidentForUser(incident, req.user),
      eta: await computeIncidentEtaSafe(incident),
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/:id/decline', requireAuth, requireRole('driver'), async (req, res, next) => {
  try {
    const incident = await declineOffer({
      incidentId: req.params.id,
      driverUser: req.user,
    });
    return res.json({ incident: sanitizeIncidentForUser(incident, req.user) });
  } catch (err) {
    return next(err);
  }
});

router.patch(
  '/:id/status',
  requireAuthOrGuest,
  requireRole('driver', 'requester', 'admin', 'guest'),
  validateBody(statusUpdateSchema),
  async (req, res, next) => {
    try {
      const incident = await transitionIncidentStatus({
        incidentId: req.params.id,
        nextStatus: req.validatedBody.status,
        actor: req.user,
      });
      return res.json({
        incident,
        eta: computeIncidentEta(incident),
      });
    } catch (err) {
      return next(err);
    }
  }
);

router.post(
  '/:id/hospital-request',
  requireAuth,
  requireRole('driver', 'admin'),
  validateBody(hospitalRequestSchema),
  async (req, res, next) => {
    try {
      const incident = await requestHospitalBed({
        incidentId: req.params.id,
        hospitalId: req.validatedBody.hospitalId,
        bedType: req.validatedBody.bedType,
        actor: req.user,
      });
      return res.json({ incident: sanitizeIncidentForUser(incident, req.user) });
    } catch (err) {
      return next(err);
    }
  }
);

router.post(
  '/:id/hospital-respond',
  requireAuth,
  requireRole('hospital'),
  validateBody(hospitalRespondSchema),
  async (req, res, next) => {
    try {
      const incident = await respondToHospitalRequest({
        incidentId: req.params.id,
        decision: req.validatedBody.decision,
        actor: req.user,
      });
      return res.json({ incident: sanitizeIncidentForUser(incident, req.user) });
    } catch (err) {
      return next(err);
    }
  }
);

export default router;
