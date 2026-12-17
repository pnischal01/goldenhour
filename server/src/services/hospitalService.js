import { Hospital, Incident, ACTIVE_INCIDENT_STATUSES } from '../models/index.js';
import { AppError } from '../utils/errors.js';
import { env } from '../config/env.js';
import { getPopulatedIncident, logIncidentEvent } from './incidentHelpers.js';
import { getNotifier } from '../realtime/bus.js';

export async function rankHospitals({
  lng,
  lat,
  emergencyType = 'OTHER',
  severity = 'HIGH',
  isDemo = false,
}) {
  const demoFilter = isDemo ? true : { $ne: true };
  const hospitals = await Hospital.aggregate([
    {
      $geoNear: {
        near: { type: 'Point', coordinates: [lng, lat] },
        distanceField: 'distanceMeters',
        spherical: true,
        query: { isDemo: demoFilter },
      },
    },
  ]);

  const needsIcu = severity === 'CRITICAL' || ['CARDIAC', 'STROKE'].includes(emergencyType);

  const scored = hospitals.map((h) => {
    const distanceKm = Number((h.distanceMeters / 1000).toFixed(2));
    const specialtyMatch = Array.isArray(h.specialties) && h.specialties.includes(emergencyType);
    const hasRelevantBed = needsIcu ? h.freeIcuBeds > 0 || h.freeBeds > 0 : h.freeBeds > 0;
    const isReady = Boolean(h.acceptingPatients) && hasRelevantBed;

    const readinessScore = isReady ? 1000 : 0;
    const specialtyScore = specialtyMatch ? 150 : 0;
    const bedsScore = Math.min(h.freeBeds, 30) * 2;
    const icuScore = Math.min(h.freeIcuBeds, 15) * (needsIcu ? 8 : 3);
    const distanceScore = Number((-distanceKm * 18).toFixed(1));
    const totalScore = Number(
      (readinessScore + specialtyScore + bedsScore + icuScore + distanceScore).toFixed(1)
    );

    return {
      ...h,
      distanceKm,
      specialtyMatch,
      isReady,
      score: totalScore,
      scoreBreakdown: {
        readinessScore,
        distanceScore,
        bedsScore,
        icuScore,
        specialtyScore,
        totalScore,
      },
      scoreReasons: [
        `Distance ${distanceKm} km (${distanceScore >= 0 ? '+' : ''}${distanceScore})`,
        `Beds ${h.freeBeds} (+${bedsScore})`,
        `ICU ${h.freeIcuBeds} (+${icuScore})`,
        specialtyMatch ? `${emergencyType} specialty (+${specialtyScore})` : 'General match (+0)',
      ],
    };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored;
}

/**
 * Automatically pre-alerts the best-ranked ready hospital not yet in declinedHospitalIds.
 * Stores hospitalOfferExpiresAt in MongoDB so timeouts survive restarts.
 */
export async function autoPreAlertHospital(
  incidentId,
  { hospitalOfferTimeoutMs = env.hospitalOfferTimeoutMs } = {}
) {
  const incident = await Incident.findById(incidentId);
  if (
    !incident ||
    !['ASSIGNED', 'ARRIVED', 'TRANSPORTING'].includes(incident.status) ||
    !['NONE', 'DECLINED'].includes(incident.hospitalStatus) ||
    incident.assignedHospitalId
  ) {
    return incident ? getPopulatedIncident(incident._id) : null;
  }

  const [lng, lat] = incident.location.coordinates;
  const ranked = await rankHospitals({
    lng,
    lat,
    emergencyType: incident.emergencyType,
    severity: incident.severity,
    isDemo: Boolean(incident.isDemo),
  });

  const declinedSet = new Set((incident.declinedHospitalIds || []).map((id) => id.toString()));
  const target = ranked.find((h) => h.isReady && !declinedSet.has(h._id.toString()));

  if (!target) {
    const noHosp = await Incident.findOneAndUpdate(
      {
        _id: incident._id,
        hospitalStatus: { $in: ['NONE', 'DECLINED'] },
        assignedHospitalId: null,
      },
      {
        $set: {
          hospitalStatus: 'NO_HOSPITAL',
          requestedHospitalId: null,
          hospitalRequestedAt: null,
          hospitalOfferExpiresAt: null,
          bedReservedType: 'NONE',
        },
      },
      { returnDocument: 'after' }
    );
    if (noHosp) {
      await logIncidentEvent({
        incidentId: noHosp._id,
        eventType: 'NO_HOSPITAL_AVAILABLE',
        metadata: { declinedCount: declinedSet.size },
      });
      const populated = await getPopulatedIncident(noHosp._id);
      getNotifier().emitIncidentUpdate(populated);
      getNotifier().emitAdminUpdate({ type: 'INCIDENT_UPDATED', incidentId: noHosp._id.toString() });
      return populated;
    }
    return getPopulatedIncident(incident._id);
  }

  const needsIcu =
    incident.severity === 'CRITICAL' || ['CARDIAC', 'STROKE'].includes(incident.emergencyType);
  const bedType = needsIcu && target.freeIcuBeds > 0 ? 'ICU' : 'REGULAR';
  const now = new Date();
  const hospitalOfferExpiresAt = new Date(now.getTime() + hospitalOfferTimeoutMs);

  const updated = await Incident.findOneAndUpdate(
    {
      _id: incident._id,
      hospitalStatus: { $in: ['NONE', 'DECLINED'] },
      assignedHospitalId: null,
    },
    {
      $set: {
        hospitalStatus: 'REQUESTED',
        requestedHospitalId: target._id,
        bedReservedType: bedType,
        hospitalRequestedAt: now,
        hospitalOfferExpiresAt,
      },
    },
    { returnDocument: 'after' }
  );

  if (!updated) {
    return getPopulatedIncident(incident._id);
  }

  await logIncidentEvent({
    incidentId: updated._id,
    eventType: 'HOSPITAL_PREALERT_SENT',
    metadata: {
      hospitalId: target._id.toString(),
      hospitalName: target.name,
      bedType,
      hospitalOfferExpiresAt: hospitalOfferExpiresAt.toISOString(),
    },
  });

  const populated = await getPopulatedIncident(updated._id);
  getNotifier().emitHospitalRequest(target._id.toString(), populated);
  getNotifier().emitIncidentUpdate(populated);
  getNotifier().emitAdminUpdate({ type: 'INCIDENT_UPDATED', incidentId: updated._id.toString() });
  return populated;
}

export async function expireSingleHospitalRequest(
  incidentId,
  { hospitalOfferTimeoutMs = env.hospitalOfferTimeoutMs } = {}
) {
  const now = new Date();
  const current = await Incident.findOne({
    _id: incidentId,
    hospitalStatus: 'REQUESTED',
    hospitalOfferExpiresAt: { $lte: now },
    status: { $in: ACTIVE_INCIDENT_STATUSES },
  });
  if (!current) return null;

  const hospId = current.requestedHospitalId;
  const updated = await Incident.findOneAndUpdate(
    {
      _id: incidentId,
      hospitalStatus: 'REQUESTED',
      requestedHospitalId: hospId,
      hospitalOfferExpiresAt: { $lte: now },
    },
    {
      $set: {
        hospitalStatus: 'DECLINED',
        requestedHospitalId: null,
        hospitalRequestedAt: null,
        hospitalOfferExpiresAt: null,
        bedReservedType: 'NONE',
      },
      ...(hospId ? { $addToSet: { declinedHospitalIds: hospId } } : {}),
    },
    { returnDocument: 'after' }
  );

  if (!updated) return null;

  await logIncidentEvent({
    incidentId: updated._id,
    eventType: 'HOSPITAL_PREALERT_EXPIRED',
    metadata: { expiredHospitalId: hospId ? hospId.toString() : null },
  });

  return autoPreAlertHospital(updated._id, { hospitalOfferTimeoutMs });
}

export async function processExpiredHospitalRequests({
  hospitalOfferTimeoutMs = env.hospitalOfferTimeoutMs,
} = {}) {
  const now = new Date();
  const expiredList = await Incident.find({
    hospitalStatus: 'REQUESTED',
    hospitalOfferExpiresAt: { $lte: now },
    status: { $in: ACTIVE_INCIDENT_STATUSES },
  }).select('_id');

  const results = [];
  for (const item of expiredList) {
    const res = await expireSingleHospitalRequest(item._id, { hospitalOfferTimeoutMs });
    if (res) results.push(res);
  }
  return results;
}

/**
 * Driver or Admin explicitly requests (or overrides) a target hospital.
 * Prevents duplicate reservation on the same hospital and releases any prior bed on override.
 */
export async function requestHospitalBed({
  incidentId,
  hospitalId,
  bedType = 'REGULAR',
  actor,
  hospitalOfferTimeoutMs = env.hospitalOfferTimeoutMs,
}) {
  const incident = await Incident.findById(incidentId);
  if (!incident) {
    throw new AppError('Incident not found', 404, 'INCIDENT_NOT_FOUND');
  }

  if (!['ASSIGNED', 'ARRIVED', 'TRANSPORTING'].includes(incident.status)) {
    throw new AppError(
      `Cannot request hospital while incident is ${incident.status}`,
      409,
      'INVALID_STATE'
    );
  }

  const isAssignedDriver =
    actor.role === 'driver' &&
    actor.ambulanceId &&
    incident.assignedAmbulanceId?.toString() === actor.ambulanceId.toString();
  if (!isAssignedDriver && actor.role !== 'admin') {
    throw new AppError('Only the assigned driver or admin can request a hospital', 403, 'FORBIDDEN');
  }

  if (
    incident.hospitalStatus === 'ACCEPTED' &&
    incident.assignedHospitalId?.toString() === hospitalId
  ) {
    throw new AppError('Incident already has an accepted bed at this hospital', 409, 'HOSPITAL_ALREADY_ASSIGNED');
  }

  const hospital = await Hospital.findById(hospitalId);
  if (!hospital) {
    throw new AppError('Hospital not found', 404, 'HOSPITAL_NOT_FOUND');
  }
  if (!hospital.acceptingPatients) {
    throw new AppError('Hospital is not currently accepting patients', 409, 'HOSPITAL_NOT_ACCEPTING');
  }

  const bedCount = bedType === 'ICU' ? hospital.freeIcuBeds : hospital.freeBeds;
  if (bedCount <= 0) {
    throw new AppError(`Hospital has no free ${bedType} beds`, 409, 'NO_BEDS_AVAILABLE');
  }

  const now = new Date();
  const hospitalOfferExpiresAt = new Date(now.getTime() + hospitalOfferTimeoutMs);
  const wasAccepted = incident.hospitalStatus === 'ACCEPTED' && incident.assignedHospitalId;
  const prevHospitalId = incident.assignedHospitalId;
  const prevBedType = incident.bedReservedType;

  const updated = await Incident.findOneAndUpdate(
    {
      _id: incidentId,
      status: { $in: ['ASSIGNED', 'ARRIVED', 'TRANSPORTING'] },
      hospitalStatus: incident.hospitalStatus,
    },
    {
      $set: {
        hospitalStatus: 'REQUESTED',
        requestedHospitalId: hospital._id,
        assignedHospitalId: null,
        bedReservedType: bedType,
        hospitalRequestedAt: now,
        hospitalOfferExpiresAt,
      },
      $pull: {
        declinedHospitalIds: hospital._id,
      },
    },
    { returnDocument: 'after' }
  );

  if (!updated) {
    throw new AppError('Hospital state changed concurrently; retry', 409, 'CONCURRENT_MODIFICATION');
  }

  if (wasAccepted && prevHospitalId && prevBedType !== 'NONE') {
    const prevField = prevBedType === 'ICU' ? 'freeIcuBeds' : 'freeBeds';
    await Hospital.findByIdAndUpdate(prevHospitalId, {
      $inc: { [prevField]: 1 },
    });
  }

  await logIncidentEvent({
    incidentId: updated._id,
    eventType: wasAccepted || incident.hospitalStatus === 'REQUESTED'
      ? 'HOSPITAL_OVERRIDE_REQUESTED'
      : 'HOSPITAL_REQUESTED',
    actorId: actor._id,
    actorRole: actor.role,
    metadata: {
      hospitalId: hospital._id.toString(),
      hospitalName: hospital.name,
      bedType,
      releasedPreviousHospitalId: wasAccepted ? prevHospitalId.toString() : null,
    },
  });

  const populated = await getPopulatedIncident(updated._id);
  getNotifier().emitHospitalRequest(hospital._id.toString(), populated);
  getNotifier().emitIncidentUpdate(populated);
  getNotifier().emitAdminUpdate({ type: 'INCIDENT_UPDATED', incidentId: updated._id.toString() });
  return populated;
}

export async function respondToHospitalRequest({
  incidentId,
  decision,
  actor,
  hospitalOfferTimeoutMs = env.hospitalOfferTimeoutMs,
}) {
  if (!actor.hospitalId) {
    throw new AppError('User is not linked to a hospital', 403, 'NO_HOSPITAL_LINKED');
  }

  const incident = await Incident.findById(incidentId);
  if (!incident) {
    throw new AppError('Incident not found', 404, 'INCIDENT_NOT_FOUND');
  }

  if (
    !incident.requestedHospitalId ||
    incident.requestedHospitalId.toString() !== actor.hospitalId.toString()
  ) {
    throw new AppError('This incident was not requested at your hospital', 403, 'FORBIDDEN');
  }

  if (incident.hospitalStatus !== 'REQUESTED') {
    throw new AppError('No pending hospital request for this incident', 409, 'REQUEST_NOT_PENDING');
  }

  if (!ACTIVE_INCIDENT_STATUSES.includes(incident.status)) {
    throw new AppError('Incident is no longer active', 409, 'INCIDENT_INACTIVE');
  }

  const now = new Date();
  if (incident.hospitalOfferExpiresAt && incident.hospitalOfferExpiresAt <= now) {
    await expireSingleHospitalRequest(incident._id, { hospitalOfferTimeoutMs });
    throw new AppError(
      'Hospital pre-alert expired and was reassigned',
      409,
      'HOSPITAL_REQUEST_EXPIRED'
    );
  }

  if (decision === 'DECLINE') {
    const declined = await Incident.findOneAndUpdate(
      {
        _id: incident._id,
        hospitalStatus: 'REQUESTED',
        requestedHospitalId: actor.hospitalId,
      },
      {
        $set: {
          hospitalStatus: 'DECLINED',
          requestedHospitalId: null,
          hospitalRequestedAt: null,
          hospitalOfferExpiresAt: null,
          bedReservedType: 'NONE',
        },
        $addToSet: { declinedHospitalIds: actor.hospitalId },
      },
      { returnDocument: 'after' }
    );

    if (!declined) {
      throw new AppError('Request already processed', 409, 'REQUEST_NOT_PENDING');
    }

    await logIncidentEvent({
      incidentId: declined._id,
      eventType: 'HOSPITAL_DECLINED',
      actorId: actor._id,
      actorRole: actor.role,
      metadata: { hospitalId: actor.hospitalId.toString() },
    });

    return autoPreAlertHospital(declined._id, { hospitalOfferTimeoutMs });
  }

  // ACCEPT: Atomic bed reservation with $gt: 0 guard to prevent overbooking under race conditions
  const bedType = incident.bedReservedType === 'ICU' ? 'ICU' : 'REGULAR';
  const bedField = bedType === 'ICU' ? 'freeIcuBeds' : 'freeBeds';

  const reservedHospital = await Hospital.findOneAndUpdate(
    {
      _id: actor.hospitalId,
      acceptingPatients: true,
      [bedField]: { $gt: 0 },
    },
    {
      $inc: { [bedField]: -1 },
    },
    { returnDocument: 'after' }
  );

  if (!reservedHospital) {
    throw new AppError(
      `Cannot accept: no free ${bedType} beds remaining or hospital closed`,
      409,
      'NO_BEDS_AVAILABLE'
    );
  }

  const acceptedIncident = await Incident.findOneAndUpdate(
    {
      _id: incident._id,
      hospitalStatus: 'REQUESTED',
      requestedHospitalId: actor.hospitalId,
      assignedHospitalId: null,
      hospitalOfferExpiresAt: { $gt: now },
      status: { $in: ACTIVE_INCIDENT_STATUSES },
    },
    {
      $set: {
        hospitalStatus: 'ACCEPTED',
        assignedHospitalId: actor.hospitalId,
        requestedHospitalId: null,
        hospitalOfferExpiresAt: null,
        bedReservedType: bedType,
      },
    },
    { returnDocument: 'after' }
  );

  if (!acceptedIncident) {
    // Compensating rollback so capacity is never leaked
    await Hospital.findByIdAndUpdate(actor.hospitalId, {
      $inc: { [bedField]: 1 },
    });
    throw new AppError('Incident request expired, was cancelled, or handled concurrently', 409, 'REQUEST_NOT_PENDING');
  }

  await logIncidentEvent({
    incidentId: acceptedIncident._id,
    eventType: 'HOSPITAL_ACCEPTED',
    actorId: actor._id,
    actorRole: actor.role,
    metadata: {
      hospitalId: actor.hospitalId.toString(),
      hospitalName: reservedHospital.name,
      bedType,
    },
  });

  const populated = await getPopulatedIncident(acceptedIncident._id);
  getNotifier().emitIncidentUpdate(populated);
  getNotifier().emitAdminUpdate({ type: 'INCIDENT_UPDATED', incidentId: acceptedIncident._id.toString() });
  return populated;
}
