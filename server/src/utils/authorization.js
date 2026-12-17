export function extractId(value) {
  if (!value) return null;
  if (typeof value === 'string') return value;
  if (value._id) return value._id.toString();
  return value.toString();
}

export function canAccessIncident(user, incident) {
  if (!user || !incident) return false;
  if (user.role === 'admin') return true;

  if (user.role === 'guest') {
    return extractId(incident._id || incident.id) === extractId(user.guestIncidentId);
  }

  const userId = extractId(user._id || user.id);
  if (user.role === 'requester') {
    return extractId(incident.requesterId) === userId;
  }

  if (user.role === 'driver') {
    const ambId = extractId(user.ambulanceId);
    if (!ambId) return false;
    return (
      extractId(incident.offeredAmbulanceId) === ambId ||
      extractId(incident.assignedAmbulanceId) === ambId
    );
  }

  if (user.role === 'hospital') {
    const hospId = extractId(user.hospitalId);
    if (!hospId) return false;
    return (
      extractId(incident.requestedHospitalId) === hospId ||
      extractId(incident.assignedHospitalId) === hospId
    );
  }

  return false;
}

/**
 * Determines whether user is permitted to view sensitive patient pre-arrival details:
 * ONLY the incident requester (or scoped guest), the ASSIGNED driver, the requested/assigned hospital, or admin.
 * Offered-but-unassigned drivers and unrelated users do NOT see patientDetails.
 */
export function canViewPatientDetails(user, incident) {
  if (!user || !incident) return false;
  if (user.role === 'admin') return true;

  if (user.role === 'guest') {
    return extractId(incident._id || incident.id) === extractId(user.guestIncidentId);
  }

  const userId = extractId(user._id || user.id);
  if (user.role === 'requester') {
    return extractId(incident.requesterId) === userId;
  }

  if (user.role === 'driver') {
    const ambId = extractId(user.ambulanceId);
    return Boolean(ambId && extractId(incident.assignedAmbulanceId) === ambId);
  }

  if (user.role === 'hospital') {
    const hospId = extractId(user.hospitalId);
    if (!hospId) return false;
    return (
      extractId(incident.requestedHospitalId) === hospId ||
      extractId(incident.assignedHospitalId) === hospId
    );
  }

  return false;
}

export function sanitizeIncidentForUser(incident, user) {
  if (!incident) return null;
  const plain = typeof incident.toObject === 'function' ? incident.toObject() : { ...incident };
  if (!canViewPatientDetails(user, plain)) {
    delete plain.patientDetails;
  }
  return plain;
}
