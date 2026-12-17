import express from 'express';
import { z } from 'zod';
import { Hospital, Incident, EMERGENCY_TYPES, ACTIVE_INCIDENT_STATUSES } from '../models/index.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validateBody, validateQuery } from '../middleware/validate.js';
import { AppError } from '../utils/errors.js';
import { rankHospitals } from '../services/hospitalService.js';

const router = express.Router();

const rankQuerySchema = z.object({
  lng: z.coerce.number().finite().min(-180).max(180),
  lat: z.coerce.number().finite().min(-90).max(90),
  emergencyType: z.enum(EMERGENCY_TYPES).optional().default('OTHER'),
  severity: z.enum(['CRITICAL', 'HIGH', 'MODERATE']).optional().default('HIGH'),
});

const capacitySchema = z.object({
  freeBeds: z.number().int().min(0).optional(),
  freeIcuBeds: z.number().int().min(0).optional(),
  totalBeds: z.number().int().min(0).optional(),
  totalIcuBeds: z.number().int().min(0).optional(),
  acceptingPatients: z.boolean().optional(),
});

router.get('/', requireAuth, async (_req, res, next) => {
  try {
    const hospitals = await Hospital.find({ isDemo: { $ne: true } }).sort({ name: 1 });
    return res.json({ hospitals });
  } catch (err) {
    return next(err);
  }
});

router.get(
  '/ranked',
  requireAuth,
  validateQuery(rankQuerySchema),
  async (req, res, next) => {
    try {
      const hospitals = await rankHospitals(req.validatedQuery);
      return res.json({ hospitals });
    } catch (err) {
      return next(err);
    }
  }
);

router.get('/me', requireAuth, requireRole('hospital'), async (req, res, next) => {
  try {
    if (!req.user.hospitalId) {
      throw new AppError('No hospital linked to this account', 404, 'HOSPITAL_NOT_FOUND');
    }
    const hospital = await Hospital.findById(req.user.hospitalId);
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

    return res.json({ hospital, incidents });
  } catch (err) {
    return next(err);
  }
});

router.patch(
  '/:id/capacity',
  requireAuth,
  requireRole('hospital', 'admin'),
  validateBody(capacitySchema),
  async (req, res, next) => {
    try {
      const hospital = await Hospital.findById(req.params.id);
      if (!hospital) {
        throw new AppError('Hospital not found', 404, 'HOSPITAL_NOT_FOUND');
      }

      if (
        req.user.role === 'hospital' &&
        req.user.hospitalId?.toString() !== hospital._id.toString()
      ) {
        throw new AppError('Cannot update another hospital capacity', 403, 'FORBIDDEN');
      }

      const nextTotalBeds = req.validatedBody.totalBeds ?? hospital.totalBeds;
      const nextFreeBeds = req.validatedBody.freeBeds ?? hospital.freeBeds;
      const nextTotalIcu = req.validatedBody.totalIcuBeds ?? hospital.totalIcuBeds;
      const nextFreeIcu = req.validatedBody.freeIcuBeds ?? hospital.freeIcuBeds;

      if (nextFreeBeds > nextTotalBeds || nextFreeIcu > nextTotalIcu) {
        throw new AppError(
          'Free beds cannot exceed total beds',
          400,
          'INVALID_CAPACITY'
        );
      }

      hospital.totalBeds = nextTotalBeds;
      hospital.freeBeds = nextFreeBeds;
      hospital.totalIcuBeds = nextTotalIcu;
      hospital.freeIcuBeds = nextFreeIcu;
      if (req.validatedBody.acceptingPatients !== undefined) {
        hospital.acceptingPatients = req.validatedBody.acceptingPatients;
      }

      await hospital.save();
      return res.json({ hospital });
    } catch (err) {
      return next(err);
    }
  }
);

export default router;
