import express from 'express';
import { z } from 'zod';
import {
  Incident,
  Ambulance,
  Hospital,
  INCIDENT_STATUSES,
  EMERGENCY_TYPES,
} from '../models/index.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validateQuery } from '../middleware/validate.js';
import { runAdminDemoScenario } from '../services/demoService.js';

const router = express.Router();

const incidentsQuerySchema = z.object({
  status: z.enum(INCIDENT_STATUSES).optional(),
  emergencyType: z.enum(EMERGENCY_TYPES).optional(),
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(1).max(100).optional().default(25),
});

router.use(requireAuth, requireRole('admin'));

router.get('/analytics', async (_req, res, next) => {
  try {
    const [incidentFacet] = await Incident.aggregate([
      {
        $facet: {
          statusCounts: [
            { $group: { _id: '$status', count: { $sum: 1 } } },
            { $project: { _id: 0, status: '$_id', count: 1 } },
            { $sort: { count: -1 } },
          ],
          emergencyTypeCounts: [
            { $group: { _id: '$emergencyType', count: { $sum: 1 } } },
            { $project: { _id: 0, emergencyType: '$_id', count: 1 } },
            { $sort: { count: -1 } },
          ],
          responseTimes: [
            {
              $project: {
                dispatchAcceptSec: {
                  $cond: [
                    { $and: ['$assignedAt', '$createdAt'] },
                    { $divide: [{ $subtract: ['$assignedAt', '$createdAt'] }, 1000] },
                    null,
                  ],
                },
                sceneArrivalSec: {
                  $cond: [
                    { $and: ['$arrivedAt', '$assignedAt'] },
                    { $divide: [{ $subtract: ['$arrivedAt', '$assignedAt'] }, 1000] },
                    null,
                  ],
                },
                transportSec: {
                  $cond: [
                    { $and: ['$handedOverAt', '$transportingAt'] },
                    { $divide: [{ $subtract: ['$handedOverAt', '$transportingAt'] }, 1000] },
                    null,
                  ],
                },
                totalHandoverSec: {
                  $cond: [
                    { $and: ['$handedOverAt', '$createdAt'] },
                    { $divide: [{ $subtract: ['$handedOverAt', '$createdAt'] }, 1000] },
                    null,
                  ],
                },
              },
            },
            {
              $group: {
                _id: null,
                avgDispatchAcceptSec: { $avg: '$dispatchAcceptSec' },
                avgSceneArrivalSec: { $avg: '$sceneArrivalSec' },
                avgTransportSec: { $avg: '$transportSec' },
                avgTotalHandoverSec: { $avg: '$totalHandoverSec' },
                totalIncidents: { $sum: 1 },
              },
            },
            { $project: { _id: 0 } },
          ],
          hotspots: [
            {
              $project: {
                lngBin: { $round: [{ $arrayElemAt: ['$location.coordinates', 0] }, 2] },
                latBin: { $round: [{ $arrayElemAt: ['$location.coordinates', 1] }, 2] },
              },
            },
            {
              $group: {
                _id: { lng: '$lngBin', lat: '$latBin' },
                count: { $sum: 1 },
              },
            },
            {
              $project: {
                _id: 0,
                coordinates: ['$_id.lng', '$_id.lat'],
                count: 1,
              },
            },
            { $sort: { count: -1 } },
          ],
        },
      },
    ]);

    const ambulanceStats = await Ambulance.aggregate([
      { $group: { _id: '$status', count: { $sum: 1 } } },
      { $project: { _id: 0, status: '$_id', count: 1 } },
    ]);

    const [hospitalTotals] = await Hospital.aggregate([
      {
        $group: {
          _id: null,
          totalHospitals: { $sum: 1 },
          totalBeds: { $sum: '$totalBeds' },
          freeBeds: { $sum: '$freeBeds' },
          totalIcuBeds: { $sum: '$totalIcuBeds' },
          freeIcuBeds: { $sum: '$freeIcuBeds' },
        },
      },
      { $project: { _id: 0 } },
    ]);

    const rt = incidentFacet?.responseTimes?.[0] || {
      avgDispatchAcceptSec: null,
      avgSceneArrivalSec: null,
      avgTransportSec: null,
      avgTotalHandoverSec: null,
      totalIncidents: 0,
    };

    return res.json({
      statusCounts: incidentFacet?.statusCounts || [],
      emergencyTypeCounts: incidentFacet?.emergencyTypeCounts || [],
      responseTimes: {
        totalIncidents: rt.totalIncidents || 0,
        avgDispatchAcceptSec:
          rt.avgDispatchAcceptSec !== null ? Number(rt.avgDispatchAcceptSec.toFixed(1)) : 0,
        avgSceneArrivalSec:
          rt.avgSceneArrivalSec !== null ? Number(rt.avgSceneArrivalSec.toFixed(1)) : 0,
        avgTransportSec:
          rt.avgTransportSec !== null ? Number(rt.avgTransportSec.toFixed(1)) : 0,
        avgTotalHandoverSec:
          rt.avgTotalHandoverSec !== null ? Number(rt.avgTotalHandoverSec.toFixed(1)) : 0,
      },
      hotspots: incidentFacet?.hotspots || [],
      ambulanceStats,
      hospitalTotals: hospitalTotals || {
        totalHospitals: 0,
        totalBeds: 0,
        freeBeds: 0,
        totalIcuBeds: 0,
        freeIcuBeds: 0,
      },
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/incidents', validateQuery(incidentsQuerySchema), async (req, res, next) => {
  try {
    const { status, emergencyType, page, limit } = req.validatedQuery;
    const filter = {};
    if (status) filter.status = status;
    if (emergencyType) filter.emergencyType = emergencyType;

    const [incidents, total] = await Promise.all([
      Incident.find(filter)
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .populate('requesterId', 'name email')
        .populate('assignedAmbulanceId', 'callSign vehicleType')
        .populate('offeredAmbulanceId', 'callSign vehicleType')
        .populate('assignedHospitalId', 'name'),
      Incident.countDocuments(filter),
    ]);

    return res.json({
      incidents,
      pagination: {
        page,
        limit,
        total,
        pages: Math.ceil(total / limit) || 1,
      },
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/fleet', async (_req, res, next) => {
  try {
    const [ambulances, hospitals] = await Promise.all([
      Ambulance.find({ isDemo: { $ne: true } }).sort({ callSign: 1 }).populate('driverId', 'name email'),
      Hospital.find({ isDemo: { $ne: true } }).sort({ name: 1 }),
    ]);
    return res.json({ ambulances, hospitals });
  } catch (err) {
    return next(err);
  }
});

router.post('/demo/run', async (_req, res, next) => {
  try {
    const result = await runAdminDemoScenario();
    return res.status(201).json(result);
  } catch (err) {
    return next(err);
  }
});

export default router;
