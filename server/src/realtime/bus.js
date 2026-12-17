let notifier = {
  emitIncidentUpdate: () => {},
  emitDriverOffer: () => {},
  emitDriverLocation: () => {},
  emitHospitalRequest: () => {},
  emitAdminUpdate: () => {},
};

export function registerRealtimeNotifier(impl) {
  notifier = { ...notifier, ...impl };
}

export function getNotifier() {
  return notifier;
}
