import {
  Incident,
  Ambulance,
  Hospital,
  ACTIVE_INCIDENT_STATUSES,
  VALID_TRANSITIONS,
  SEVERITY_PRIORITY,
} from '../models/index.js';
import { AppError } from '../utils/errors.js';
import { env } from '../config/env.js';
import { getNotifier } from '../realtime/bus.js';
import { logIncidentEvent, getPopulatedIncident } from './incidentHelpers.js';
import { autoPreAlertHospital, processExpiredHospitalRequests } from './hospitalService.js';
import { haversineKm, buildDistanceFallback, getRouteEstimate } from './routingService.js';

export { logIncidentEvent, getPopulatedIncident, haversineKm };

export function estimateEtaMinutes(fromCoords, toCoords) {
  return buildDistanceFallback(fromCoords, toCoords);
}

export async function computeIncidentEta(incident) {
  if (!incident) return null;
  const amb = incident.assignedAmbulanceId || incident.offeredAmbulanceId;
  const ambCoords = amb?.location?.coordinates;
  if (!ambCoords) return null;

  if (incident.status === 'TRANSPORTING' && incident.assignedHospitalId?.location?.coordinates) {
    return getRouteEstimate(ambCoords, incident.assignedHospitalId.location.coordinates);
  }
  if (['OFFERED', 'ASSIGNED'].includes(incident.status) && incident.location?.coordinates) {
    return getRouteEstimate(ambCoords, incident.location.coordinates);
  }
  return null;
}

/**
 * Finds nearest AVAILABLE ambulance (excluding declinedAmbulanceIds) and atomically claims it.
 * Guarantees one ambulance can never be offered or assigned to two incidents simultaneously.
 */
export async function offerNearestAmbulance(incidentId, { offerTimeoutMs = env.offerTimeoutMs } = {}) {
  const incident = await Incident.findById(incidentId);
  if (!incident || incident.status !== 'REQUESTED') {
    return incident;
  }

  const demoFilter = incident.isDemo ? true : { $ne: true };
  const candidates = await Ambulance.aggregate([
    {
      $geoNear: {
        near: incident.location,
        distanceField: 'distanceMeters',
        spherical: true,
        query: {
          status: 'AVAILABLE',
          activeIncidentId: null,
          isDemo: demoFilter,
          _id: { $nin: incident.declinedAmbulanceIds || [] },
        },
      },
    },
    { $limit: 10 },
  ]);

  let claimedAmbulance = null;
  for (const candidate of candidates) {
    const claimed = await Ambulance.findOneAndUpdate(
      {
        _id: candidate._id,
        status: 'AVAILABLE',
        activeIncidentId: null,
      },
      {
        $set: {
          status: 'OFFERED',
          activeIncidentId: incident._id,
        },
      },
      { returnDocument: 'after' }
    );
    if (claimed) {
      claimedAmbulance = claimed;
      break;
    }
  }

  if (!claimedAmbulance) {
    const hadDeclines = (incident.declinedAmbulanceIds || []).length > 0;
    const updated = await Incident.findOneAndUpdate(
      { _id: incident._id, status: 'REQUESTED' },
      {
        $set: {
          status: 'NO_AMBULANCE',
          offeredAmbulanceId: null,
          offerExpiresAt: null,
          nextRetryAt: hadDeclines ? new Date(Date.now() + 5000) : null,
        },
      },
      { returnDocument: 'after' }
    );
    if (updated) {
      await logIncidentEvent({
        incidentId: updated._id,
        eventType: 'NO_AMBULANCE_AVAILABLE',
        fromStatus: 'REQUESTED',
        toStatus: 'NO_AMBULANCE',
      });
      const populated = await getPopulatedIncident(updated._id);
      getNotifier().emitIncidentUpdate(populated);
      getNotifier().emitAdminUpdate({ type: 'INCIDENT_UPDATED', incidentId: updated._id.toString() });
      return populated;
    }
    return getPopulatedIncident(incident._id);
  }

  const now = new Date();
  const offerExpiresAt = new Date(now.getTime() + offerTimeoutMs);

  const offeredIncident = await Incident.findOneAndUpdate(
    { _id: incident._id, status: 'REQUESTED' },
    {
      $set: {
        status: 'OFFERED',
        offeredAmbulanceId: claimedAmbulance._id,
        offerExpiresAt,
        offeredAt: incident.offeredAt || now,
      },
    },
    { returnDocument: 'after' }
  );

  if (!offeredIncident) {
    // Incident was cancelled or modified concurrently; release claimed ambulance.
    await Ambulance.findOneAndUpdate(
      { _id: claimedAmbulance._id, status: 'OFFERED', activeIncidentId: incident._id },
      { $set: { status: 'AVAILABLE', activeIncidentId: null } }
    );
    return getPopulatedIncident(incident._id);
  }

  await logIncidentEvent({
    incidentId: offeredIncident._id,
    eventType: 'OFFER_SENT',
    fromStatus: 'REQUESTED',
    toStatus: 'OFFERED',
    metadata: {
      ambulanceId: claimedAmbulance._id.toString(),
      callSign: claimedAmbulance.callSign,
      offerExpiresAt: offerExpiresAt.toISOString(),
    },
  });

  const populated = await getPopulatedIncident(offeredIncident._id);
  getNotifier().emitDriverOffer(claimedAmbulance._id.toString(), populated);
  getNotifier().emitIncidentUpdate(populated);
  getNotifier().emitAdminUpdate({ type: 'INCIDENT_UPDATED', incidentId: offeredIncident._id.toString() });
  return populated;
}

/**
 * Creates an SOS incident for a requester (enforcing 1 active incident per requester)
 * and immediately attempts to offer the nearest available ambulance.
 */
export async function createSosIncident({
  requesterId = null,
  isGuest = false,
  isDemo = false,
  guestKeyHash = null,
  lng,
  lat,
  emergencyType,
  severity = 'HIGH',
  notes = '',
  address = '',
  patientDetails = null,
  offerTimeoutMs = env.offerTimeoutMs,
}) {
  if (isGuest) {
    if (!guestKeyHash) {
      throw new AppError('Guest identifier missing', 400, 'VALIDATION_ERROR');
    }
    const existingGuest = await Incident.findOne({
      guestKeyHash,
      status: { $in: ACTIVE_INCIDENT_STATUSES },
    });
    if (existingGuest) {
      throw new AppError(
        'An active guest SOS is already in progress for this device/location',
        409,
        'ACTIVE_INCIDENT_EXISTS',
        { activeIncidentId: existingGuest._id.toString() }
      );
    }
  } else {
    const existingActive = await Incident.findOne({
      requesterId,
      status: { $in: ACTIVE_INCIDENT_STATUSES },
    });

    if (existingActive) {
      throw new AppError(
        'You already have an active emergency incident in progress',
        409,
        'ACTIVE_INCIDENT_EXISTS',
        { activeIncidentId: existingActive._id.toString() }
      );
    }
  }

  const normalizedPatient = patientDetails
    ? {
        ageGroup: patientDetails.ageGroup || null,
        consciousness: patientDetails.consciousness || null,
        breathing: patientDetails.breathing || null,
      }
    : undefined;

  let incident;
  try {
    incident = await Incident.create({
      requesterId: isGuest ? null : requesterId,
      isGuest: Boolean(isGuest),
      isDemo: Boolean(isDemo),
      guestKeyHash: isGuest ? guestKeyHash : null,
      emergencyType,
      severity,
      priorityRank: SEVERITY_PRIORITY[severity] || 2,
      maxRetries: env.maxDispatchRetries,
      notes,
      address,
      ...(normalizedPatient ? { patientDetails: normalizedPatient } : {}),
      status: 'REQUESTED',
      location: {
        type: 'Point',
        coordinates: [lng, lat],
      },
    });
  } catch (err) {
    if (err?.code === 11000) {
      throw new AppError(
        'You already have an active emergency incident in progress',
        409,
        'ACTIVE_INCIDENT_EXISTS'
      );
    }
    throw err;
  }

  await logIncidentEvent({
    incidentId: incident._id,
    eventType: isGuest ? 'GUEST_INCIDENT_CREATED' : 'INCIDENT_CREATED',
    fromStatus: null,
    toStatus: 'REQUESTED',
    actorId: isGuest ? null : requesterId,
    actorRole: isGuest ? 'guest' : 'requester',
    metadata: { emergencyType, severity, coordinates: [lng, lat], isGuest: Boolean(isGuest) },
  });

  return offerNearestAmbulance(incident._id, { offerTimeoutMs });
}

/**
 * Atomically expires an OFFERED incident if its offerExpiresAt <= now,
 * frees the ambulance, records it as declined/timed-out, and reassigns.
 */
export async function expireAndReassignOffer(incidentId, { offerTimeoutMs = env.offerTimeoutMs } = {}) {
  return expireSingleExpiredOffer(incidentId, { offerTimeoutMs });
}

/**
 * Sweeps all expired OFFERED incidents in the database. Safe to call on startup and interval.
 */
export async function processExpiredOffers({ offerTimeoutMs = env.offerTimeoutMs } = {}) {
  const now = new Date();
  const expiredList = await Incident.find({
    status: 'OFFERED',
    offerExpiresAt: { $lte: now },
  }).select('_id offeredAmbulanceId');

  const results = [];
  for (const item of expiredList) {
    const res = await expireSingleExpiredOffer(item._id, { offerTimeoutMs });
    if (res) results.push(res);
  }
  return results;
}

async function expireSingleExpiredOffer(incidentId, { offerTimeoutMs = env.offerTimeoutMs } = {}) {
  const now = new Date();
  const current = await Incident.findOne({
    _id: incidentId,
    status: 'OFFERED',
    offerExpiresAt: { $lte: now },
  });
  if (!current) return null;

  const ambId = current.offeredAmbulanceId;
  const updated = await Incident.findOneAndUpdate(
    {
      _id: incidentId,
      status: 'OFFERED',
      offeredAmbulanceId: ambId,
      offerExpiresAt: { $lte: now },
    },
    {
      $set: {
        status: 'REQUESTED',
        offeredAmbulanceId: null,
        offerExpiresAt: null,
      },
      ...(ambId ? { $addToSet: { declinedAmbulanceIds: ambId } } : {}),
    },
    { returnDocument: 'after' }
  );

  if (!updated) return null;

  if (ambId) {
    await Ambulance.findOneAndUpdate(
      { _id: ambId, status: 'OFFERED', activeIncidentId: updated._id },
      { $set: { status: 'AVAILABLE', activeIncidentId: null } }
    );
  }

  await logIncidentEvent({
    incidentId: updated._id,
    eventType: 'OFFER_EXPIRED',
    fromStatus: 'OFFERED',
    toStatus: 'REQUESTED',
    metadata: { expiredAmbulanceId: ambId ? ambId.toString() : null },
  });

  return offerNearestAmbulance(updated._id, { offerTimeoutMs });
}

/**
 * Driver accepts an active, unexpired offer.
 */
export async function acceptOffer({ incidentId, driverUser }) {
  if (!driverUser.ambulanceId) {
    throw new AppError('Driver account is not linked to an ambulance', 403, 'NO_AMBULANCE_LINKED');
  }

  const now = new Date();
  const current = await Incident.findById(incidentId);
  if (!current) {
    throw new AppError('Incident not found', 404, 'INCIDENT_NOT_FOUND');
  }

  if (
    current.status === 'OFFERED' &&
    current.offeredAmbulanceId?.toString() === driverUser.ambulanceId.toString() &&
    current.offerExpiresAt &&
    current.offerExpiresAt <= now
  ) {
    await expireSingleExpiredOffer(current._id);
    throw new AppError('Offer has expired and was reassigned', 409, 'OFFER_EXPIRED');
  }

  const assigned = await Incident.findOneAndUpdate(
    {
      _id: incidentId,
      status: 'OFFERED',
      offeredAmbulanceId: driverUser.ambulanceId,
      offerExpiresAt: { $gt: now },
    },
    {
      $set: {
        status: 'ASSIGNED',
        assignedAmbulanceId: driverUser.ambulanceId,
        offeredAmbulanceId: null,
        offerExpiresAt: null,
        assignedAt: now,
      },
    },
    { returnDocument: 'after' }
  );

  if (!assigned) {
    throw new AppError(
      'Offer is no longer available or has expired',
      409,
      'OFFER_NOT_AVAILABLE'
    );
  }

  await Ambulance.findOneAndUpdate(
    {
      _id: driverUser.ambulanceId,
      activeIncidentId: assigned._id,
    },
    {
      $set: { status: 'BUSY', activeIncidentId: assigned._id },
    }
  );

  await logIncidentEvent({
    incidentId: assigned._id,
    eventType: 'OFFER_ACCEPTED',
    fromStatus: 'OFFERED',
    toStatus: 'ASSIGNED',
    actorId: driverUser._id,
    actorRole: 'driver',
    metadata: { ambulanceId: driverUser.ambulanceId.toString() },
  });

  // Phase 1: Automatically pre-alert the best-ranked suitable hospital on assignment
  return autoPreAlertHospital(assigned._id);
}

/**
 * Driver declines an offer, freeing the ambulance and triggering immediate reassignment.
 */
export async function declineOffer({ incidentId, driverUser, offerTimeoutMs = env.offerTimeoutMs }) {
  if (!driverUser.ambulanceId) {
    throw new AppError('Driver account is not linked to an ambulance', 403, 'NO_AMBULANCE_LINKED');
  }

  const updated = await Incident.findOneAndUpdate(
    {
      _id: incidentId,
      status: 'OFFERED',
      offeredAmbulanceId: driverUser.ambulanceId,
    },
    {
      $set: {
        status: 'REQUESTED',
        offeredAmbulanceId: null,
        offerExpiresAt: null,
      },
      $addToSet: {
        declinedAmbulanceIds: driverUser.ambulanceId,
      },
    },
    { returnDocument: 'after' }
  );

  if (!updated) {
    throw new AppError('No active offer for this ambulance on this incident', 409, 'OFFER_NOT_AVAILABLE');
  }

  await Ambulance.findOneAndUpdate(
    { _id: driverUser.ambulanceId, activeIncidentId: updated._id },
    { $set: { status: 'AVAILABLE', activeIncidentId: null } }
  );

  await logIncidentEvent({
    incidentId: updated._id,
    eventType: 'OFFER_DECLINED',
    fromStatus: 'OFFERED',
    toStatus: 'REQUESTED',
    actorId: driverUser._id,
    actorRole: 'driver',
    metadata: { ambulanceId: driverUser.ambulanceId.toString() },
  });

  return offerNearestAmbulance(updated._id, { offerTimeoutMs });
}

/**
 * Transitions incident status while enforcing state machine and role ownership.
 */
export async function transitionIncidentStatus({ incidentId, nextStatus, actor }) {
  const incident = await Incident.findById(incidentId);
  if (!incident) {
    throw new AppError('Incident not found', 404, 'INCIDENT_NOT_FOUND');
  }

  const allowedNext = VALID_TRANSITIONS[incident.status] || [];
  if (!allowedNext.includes(nextStatus)) {
    throw new AppError(
      `Invalid status transition from ${incident.status} to ${nextStatus}`,
      409,
      'INVALID_TRANSITION'
    );
  }

  if (nextStatus === 'CANCELLED') {
    const isGuestOwner =
      actor.role === 'guest' && incident._id.toString() === actor.guestIncidentId;
    const isOwner =
      incident.requesterId && incident.requesterId.toString() === actor._id?.toString();
    if (!isOwner && !isGuestOwner && actor.role !== 'admin') {
      throw new AppError('Only the incident requester or admin can cancel', 403, 'FORBIDDEN');
    }
  } else if (['ARRIVED', 'TRANSPORTING', 'HANDED_OVER'].includes(nextStatus)) {
    const isAssignedDriver =
      actor.role === 'driver' &&
      actor.ambulanceId &&
      incident.assignedAmbulanceId?.toString() === actor.ambulanceId.toString();
    if (!isAssignedDriver && actor.role !== 'admin') {
      throw new AppError('Only the assigned driver can advance incident status', 403, 'FORBIDDEN');
    }
  } else {
    throw new AppError('Unsupported direct transition', 409, 'INVALID_TRANSITION');
  }

  const now = new Date();
  const timestampField = {
    ARRIVED: { arrivedAt: now },
    TRANSPORTING: { transportingAt: now },
    HANDED_OVER: { handedOverAt: now },
    CANCELLED: { cancelledAt: now },
  }[nextStatus] || {};

  const updated = await Incident.findOneAndUpdate(
    { _id: incident._id, status: incident.status },
    {
      $set: {
        status: nextStatus,
        ...(nextStatus === 'CANCELLED'
          ? {
              offeredAmbulanceId: null,
              offerExpiresAt: null,
              requestedHospitalId: null,
              hospitalOfferExpiresAt: null,
              hospitalStatus: 'NONE',
              assignedHospitalId: null,
              bedReservedType: 'NONE',
            }
          : {}),
        ...(nextStatus === 'HANDED_OVER' && incident.hospitalStatus === 'REQUESTED'
          ? {
              requestedHospitalId: null,
              hospitalOfferExpiresAt: null,
              hospitalStatus: 'NONE',
              bedReservedType: 'NONE',
            }
          : {}),
        ...timestampField,
      },
    },
    { returnDocument: 'before' }
  );

  if (!updated) {
    throw new AppError('Incident state changed concurrently; retry', 409, 'CONCURRENT_MODIFICATION');
  }

  if (nextStatus === 'HANDED_OVER' || nextStatus === 'CANCELLED') {
    await Ambulance.updateMany(
      { activeIncidentId: updated._id },
      { $set: { status: 'AVAILABLE', activeIncidentId: null } }
    );

    // Release reserved hospital bed exactly once if cancelled prior to handover
    if (
      nextStatus === 'CANCELLED' &&
      updated.assignedHospitalId &&
      updated.bedReservedType !== 'NONE'
    ) {
      const incField = updated.bedReservedType === 'ICU' ? 'freeIcuBeds' : 'freeBeds';
      await Hospital.findByIdAndUpdate(updated.assignedHospitalId, {
        $inc: { [incField]: 1 },
      });
    }
  }

  await logIncidentEvent({
    incidentId: updated._id,
    eventType: 'STATUS_CHANGE',
    fromStatus: incident.status,
    toStatus: nextStatus,
    actorId: actor.role === 'guest' ? null : actor._id,
    actorRole: actor.role,
  });

  if (nextStatus === 'HANDED_OVER' || nextStatus === 'CANCELLED') {
    await processNoAmbulanceQueue();
  }

  const populated = await getPopulatedIncident(updated._id);
  getNotifier().emitIncidentUpdate(populated);
  getNotifier().emitAdminUpdate({ type: 'INCIDENT_UPDATED', incidentId: updated._id.toString() });
  return populated;
}

/**
 * Retries queued NO_AMBULANCE incidents when ambulances become available:
 * CRITICAL first, then HIGH, then MODERATE, and oldest first within each priority,
 * bounded by maxRetries and atomic claim preconditions.
 */
export async function processNoAmbulanceQueue({
  offerTimeoutMs = env.offerTimeoutMs,
} = {}) {
  const availableCount = await Ambulance.countDocuments({
    status: 'AVAILABLE',
    activeIncidentId: null,
    isDemo: { $ne: true },
  });
  if (availableCount === 0) return [];

  const now = new Date();
  const candidates = await Incident.find({
    status: 'NO_AMBULANCE',
    isDemo: { $ne: true },
    $expr: { $lt: ['$retryCount', '$maxRetries'] },
    $or: [{ nextRetryAt: null }, { nextRetryAt: { $lte: now } }],
  })
    .sort({ priorityRank: 1, createdAt: 1 })
    .limit(10);

  const retriedResults = [];
  for (const candidate of candidates) {
    const stillAvailable = await Ambulance.exists({
      status: 'AVAILABLE',
      activeIncidentId: null,
      isDemo: { $ne: true },
    });
    if (!stillAvailable) break;

    if (candidate.requesterId) {
      const hasOtherActive = await Incident.exists({
        _id: { $ne: candidate._id },
        requesterId: candidate.requesterId,
        status: { $in: ACTIVE_INCIDENT_STATUSES },
      });
      if (hasOtherActive) {
        await Incident.findByIdAndUpdate(candidate._id, {
          $set: { retryCount: candidate.maxRetries },
        });
        continue;
      }
    }

    const claimed = await Incident.findOneAndUpdate(
      {
        _id: candidate._id,
        status: 'NO_AMBULANCE',
        retryCount: candidate.retryCount,
        $expr: { $lt: ['$retryCount', '$maxRetries'] },
      },
      {
        $set: {
          status: 'REQUESTED',
          declinedAmbulanceIds: [],
          offeredAmbulanceId: null,
          offerExpiresAt: null,
          nextRetryAt: null,
        },
        $inc: { retryCount: 1 },
      },
      { returnDocument: 'after' }
    );

    if (!claimed) continue;

    await logIncidentEvent({
      incidentId: claimed._id,
      eventType: 'NO_AMBULANCE_RETRY',
      fromStatus: 'NO_AMBULANCE',
      toStatus: 'REQUESTED',
      metadata: {
        retryCount: claimed.retryCount,
        maxRetries: claimed.maxRetries,
        severity: claimed.severity,
      },
    });

    const result = await offerNearestAmbulance(claimed._id, { offerTimeoutMs });
    if (result) retriedResults.push(result);
  }

  return retriedResults;
}

let sweeperInterval = null;

export function startDispatchSweeper({ intervalMs = 1000 } = {}) {
  if (sweeperInterval) return;
  const sweep = async () => {
    await processExpiredOffers();
    await processExpiredHospitalRequests();
    await processNoAmbulanceQueue();
  };
  // Run immediately on startup so offers/pre-alerts expired during downtime recover right away.
  sweep().catch((err) => {
    console.error('[sweeper] Startup expiry sweep error:', err);
  });
  sweeperInterval = setInterval(() => {
    sweep().catch((err) => {
      console.error('[sweeper] Interval expiry sweep error:', err);
    });
  }, intervalMs);
}

export function stopDispatchSweeper() {
  if (sweeperInterval) {
    clearInterval(sweeperInterval);
    sweeperInterval = null;
  }
}

export { expireSingleExpiredOffer };
