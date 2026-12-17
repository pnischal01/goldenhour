import { Incident, IncidentEvent } from '../models/index.js';

export async function logIncidentEvent({
  incidentId,
  eventType,
  fromStatus = null,
  toStatus = null,
  actorId = null,
  actorRole = 'system',
  isDemo = false,
  metadata = {},
}) {
  return IncidentEvent.create({
    incidentId,
    eventType,
    fromStatus,
    toStatus,
    actorId,
    actorRole,
    isDemo: Boolean(isDemo),
    metadata,
  });
}

export async function getPopulatedIncident(incidentId) {
  return Incident.findById(incidentId)
    .populate('requesterId', 'name email phone role')
    .populate('offeredAmbulanceId', 'callSign vehicleType status location driverId lastLocationAt')
    .populate('assignedAmbulanceId', 'callSign vehicleType status location driverId lastLocationAt')
    .populate('requestedHospitalId', 'name address specialties freeBeds freeIcuBeds location')
    .populate('assignedHospitalId', 'name address specialties freeBeds freeIcuBeds location');
}
