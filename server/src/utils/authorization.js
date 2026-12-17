export function extractId(value) {
  if (!value) return null;
  if (typeof value === 'string') return value;
  if (value._id) return value._id.toString();
  return value.toString();
}

export function canAccessIncident(user, incident) {
  if (!user || !incident) return false;
  if (user.role === 'admin') return true;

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
