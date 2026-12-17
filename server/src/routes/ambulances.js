import express from 'express';
import { z } from 'zod';
import { Ambulance, Incident, ACTIVE_INCIDENT_STATUSES } from '../models/index.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { AppError } from '../utils/errors.js';
import { estimateEtaMinutes, getPopulatedIncident } from '../services/dispatchService.js';
import { getNotifier } from '../realtime/bus.js';

const router = express.Router();

const locationSchema = z.object({
  lng: z.number().finite().min(-180).max(180),
  lat: z.number().finite().min(-90).max(90),
});

const statusSchema = z.object({
  status: z.enum(['AVAILABLE', 'OFFLINE']),
});

router.get('/me', requireAuth, requireRole('driver'), async (req, res, next) => {
  try {
    if (!req.user.ambulanceId) {
      throw new AppError('No ambulance assigned to this driver', 404, 'AMBULANCE_NOT_FOUND');
    }
    const ambulance = await Ambulance.findById(req.user.ambulanceId);
    return res.json({ ambulance });
  } catch (err) {
    return next(err);
  }
});

router.patch(
  '/location',
  requireAuth,
  requireRole('driver'),
  validateBody(locationSchema),
  async (req, res, next) => {
    try {
      if (!req.user.ambulanceId) {
        throw new AppError('No ambulance assigned to this driver', 404, 'AMBULANCE_NOT_FOUND');
      }
      const { lng, lat } = req.validatedBody;
      const ambulance = await Ambulance.findByIdAndUpdate(
        req.user.ambulanceId,
        {
          $set: {
            location: { type: 'Point', coordinates: [lng, lat] },
            lastLocationAt: new Date(),
          },
        },
        { returnDocument: 'after' }
      );

      if (ambulance?.activeIncidentId) {
        const incident = await getPopulatedIncident(ambulance.activeIncidentId);
        if (incident && ACTIVE_INCIDENT_STATUSES.includes(incident.status)) {
          let eta = null;
          if (incident.status === 'TRANSPORTING' && incident.assignedHospitalId?.location?.coordinates) {
            eta = estimateEtaMinutes([lng, lat], incident.assignedHospitalId.location.coordinates);
          } else if (['OFFERED', 'ASSIGNED'].includes(incident.status)) {
            eta = estimateEtaMinutes([lng, lat], incident.location.coordinates);
          }
          getNotifier().emitDriverLocation(incident._id.toString(), {
            incidentId: incident._id.toString(),
            ambulanceId: ambulance._id.toString(),
            callSign: ambulance.callSign,
            coordinates: [lng, lat],
            eta,
            updatedAt: ambulance.lastLocationAt,
          });
        }
      }

      return res.json({ ambulance });
    } catch (err) {
      return next(err);
    }
  }
);

router.patch(
  '/status',
  requireAuth,
  requireRole('driver'),
  validateBody(statusSchema),
  async (req, res, next) => {
    try {
      if (!req.user.ambulanceId) {
        throw new AppError('No ambulance assigned to this driver', 404, 'AMBULANCE_NOT_FOUND');
      }
      const ambulance = await Ambulance.findOneAndUpdate(
        { _id: req.user.ambulanceId, activeIncidentId: null },
        { $set: { status: req.validatedBody.status } },
        { returnDocument: 'after' }
      );
      if (!ambulance) {
        throw new AppError(
          'Cannot change availability while assigned or offered an active incident',
          409,
          'AMBULANCE_BUSY'
        );
      }
      return res.json({ ambulance });
    } catch (err) {
      return next(err);
    }
  }
);

export default router;
