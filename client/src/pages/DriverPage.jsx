import { useState, useEffect, useCallback, useRef } from 'react';
import {
  Truck,
  Play,
  Pause,
  Navigation,
  CheckCircle2,
  X,
  AlertCircle,
  Building2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { apiFetch } from '../lib/api.js';
import { getSocket } from '../lib/socket.js';
import { playOfferAlertTone } from '../lib/sound.js';
import { LiveMap } from '../components/LiveMap.jsx';
import { StatusBadge } from '../components/StatusBadge.jsx';
import { SeverityBadge } from '../components/SeverityBadge.jsx';
import { CountdownRing } from '../components/CountdownRing.jsx';

export function DriverPage() {
  const [ambulance, setAmbulance] = useState(null);
  const [incident, setIncident] = useState(null);
  const [eta, setEta] = useState(null);
  const [hospitals, setHospitals] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [secondsLeft, setSecondsLeft] = useState(null);
  const [bedType, setBedType] = useState('REGULAR');
  const [simulating, setSimulating] = useState(false);
  const [muted, setMuted] = useState(() => {
    try {
      return window.localStorage.getItem('gh_sound_muted') === 'true';
    } catch {
      return false;
    }
  });
  const simTimerRef = useRef(null);
  const lastAlertedOfferRef = useRef(null);

  const toggleMute = () => {
    setMuted((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem('gh_sound_muted', String(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  useEffect(() => {
    if (
      incident?.status === 'OFFERED' &&
      incident._id &&
      lastAlertedOfferRef.current !== incident._id
    ) {
      lastAlertedOfferRef.current = incident._id;
      if (!muted) {
        playOfferAlertTone();
      }
    }
  }, [incident?.status, incident?._id, muted]);

  const loadState = useCallback(async () => {
    try {
      setError('');
      const data = await apiFetch('/api/incidents/active');
      setAmbulance(data.ambulance || null);
      setIncident(data.incident || null);
      setEta(data.eta || null);
    } catch (err) {
      setError(err.message || 'Failed to load driver console');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadState();
  }, [loadState]);

  useEffect(() => {
    const socket = getSocket();
    if (!socket.connected) socket.connect();

    const handleConnect = () => socket.emit('sync:active');
    const handleOffer = (payload) => {
      if (payload?.incident) {
        setIncident(payload.incident);
        setEta(payload.eta || null);
      }
    };
    const handleSync = (payload) => {
      if (!payload) return;
      setIncident(payload.incident || null);
      setEta(payload.eta || null);
    };
    const handleUpdated = (payload) => {
      if (payload?.incident) {
        setIncident(payload.incident);
        if (payload.eta !== undefined) setEta(payload.eta);
        if (['HANDED_OVER', 'CANCELLED', 'NO_AMBULANCE'].includes(payload.incident.status)) {
          setSimulating(false);
          loadState();
        }
      }
    };

    socket.on('connect', handleConnect);
    socket.on('driver:offer', handleOffer);
    socket.on('incident:sync', handleSync);
    socket.on('incident:updated', handleUpdated);

    if (incident?._id) {
      socket.emit('incident:join', { incidentId: incident._id });
    }

    return () => {
      socket.off('connect', handleConnect);
      socket.off('driver:offer', handleOffer);
      socket.off('incident:sync', handleSync);
      socket.off('incident:updated', handleUpdated);
    };
  }, [incident?._id, loadState]);

  useEffect(() => {
    if (incident?.status !== 'OFFERED' || !incident.offerExpiresAt) {
      setSecondsLeft(null);
      return undefined;
    }
    const tick = () => {
      const diff = Math.max(0, Math.ceil((new Date(incident.offerExpiresAt).getTime() - Date.now()) / 1000));
      setSecondsLeft(diff);
      if (diff === 0) {
        setTimeout(() => loadState(), 1200);
      }
    };
    tick();
    const id = setInterval(tick, 500);
    return () => clearInterval(id);
  }, [incident?.status, incident?.offerExpiresAt, loadState]);

  const sendLocation = useCallback(async (coords) => {
    const socket = getSocket();
    setAmbulance((prev) =>
      prev ? { ...prev, location: { type: 'Point', coordinates: coords } } : prev
    );
    if (socket.connected) {
      socket.emit('driver:location', { lng: coords[0], lat: coords[1] });
    } else {
      await apiFetch('/api/ambulances/location', {
        method: 'PATCH',
        body: { lng: coords[0], lat: coords[1] },
      });
    }
  }, []);

  useEffect(() => {
    if (!simulating || !ambulance?.location?.coordinates || !incident) {
      if (simTimerRef.current) clearInterval(simTimerRef.current);
      return undefined;
    }

    const target =
      incident.status === 'TRANSPORTING' && incident.assignedHospitalId?.location?.coordinates
        ? incident.assignedHospitalId.location.coordinates
        : incident.location?.coordinates;

    if (!target) {
      setSimulating(false);
      return undefined;
    }

    simTimerRef.current = setInterval(() => {
      setAmbulance((currentAmb) => {
        const curr = currentAmb?.location?.coordinates;
        if (!curr) return currentAmb;
        const dLng = target[0] - curr[0];
        const dLat = target[1] - curr[1];
        const dist = Math.hypot(dLng, dLat);
        if (dist < 0.0008) {
          sendLocation(target);
          setSimulating(false);
          return currentAmb;
        }
        const stepRatio = Math.min(1, 0.0022 / dist);
        const nextCoords = [
          Number((curr[0] + dLng * stepRatio).toFixed(6)),
          Number((curr[1] + dLat * stepRatio).toFixed(6)),
        ];
        sendLocation(nextCoords);
        return {
          ...currentAmb,
          location: { type: 'Point', coordinates: nextCoords },
        };
      });
    }, 1200);

    return () => clearInterval(simTimerRef.current);
  }, [simulating, incident, ambulance?.location?.coordinates, sendLocation]);

  const handleAccept = async () => {
    setError('');
    try {
      const data = await apiFetch(`/api/incidents/${incident._id}/accept`, { method: 'POST' });
      setIncident(data.incident);
      setEta(data.eta);
      await loadState();
    } catch (err) {
      setError(err.message || 'Accept failed');
      await loadState();
    }
  };

  const handleDecline = async () => {
    setError('');
    try {
      const incId = incident._id;
      await apiFetch(`/api/incidents/${incId}/decline`, { method: 'POST' });
      getSocket().emit('incident:leave', { incidentId: incId });
      setIncident(null);
      await loadState();
    } catch (err) {
      setError(err.message || 'Decline failed');
    }
  };

  const handleStatusChange = async (status) => {
    setError('');
    try {
      const data = await apiFetch(`/api/incidents/${incident._id}/status`, {
        method: 'PATCH',
        body: { status },
      });
      setIncident(data.incident);
      setEta(data.eta);
      if (status === 'HANDED_OVER') {
        setSimulating(false);
        setIncident(null);
        await loadState();
      }
    } catch (err) {
      setError(err.message || 'Status update failed');
    }
  };

  const toggleAvailability = async () => {
    if (!ambulance) return;
    const next = ambulance.status === 'OFFLINE' ? 'AVAILABLE' : 'OFFLINE';
    try {
      const data = await apiFetch('/api/ambulances/status', {
        method: 'PATCH',
        body: { status: next },
      });
      setAmbulance(data.ambulance);
    } catch (err) {
      setError(err.message || 'Cannot change status');
    }
  };

  const fetchRankedHospitals = async () => {
    if (!incident) return;
    setError('');
    try {
      const [lng, lat] = ambulance?.location?.coordinates || incident.location.coordinates;
      const data = await apiFetch(
        `/api/hospitals/ranked?lng=${lng}&lat=${lat}&emergencyType=${incident.emergencyType}`
      );
      setHospitals(data.hospitals || []);
    } catch (err) {
      setError(err.message || 'Failed to load hospital rankings');
    }
  };

  const requestHospital = async (hospitalId) => {
    setError('');
    try {
      const data = await apiFetch(`/api/incidents/${incident._id}/hospital-request`, {
        method: 'POST',
        body: { hospitalId, bedType },
      });
      setIncident(data.incident);
    } catch (err) {
      setError(err.message || 'Hospital request failed');
    }
  };

  if (loading) {
    return (
      <div className="py-16 text-center text-gray-500 dark:text-slate-400">
        Loading driver console...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white flex items-center gap-2">
            <Truck className="w-6 h-6 text-cyan-600 dark:text-cyan-400" aria-hidden="true" />
            <span>Driver Console — {ambulance?.callSign || 'Unassigned'}</span>
          </h1>
          <p className="text-sm text-gray-600 dark:text-slate-400">
            Unit status: <strong className="text-gray-900 dark:text-slate-200">{ambulance?.status}</strong> •{' '}
            {ambulance?.vehicleType}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={toggleMute}
            aria-pressed={muted}
            aria-label={muted ? 'Unmute offer alerts' : 'Mute offer alerts'}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white hover:bg-gray-100 border border-gray-300 text-gray-800 dark:bg-slate-800 dark:hover:bg-slate-700 dark:border-slate-700 text-xs font-semibold dark:text-slate-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
          >
            {muted ? (
              <VolumeX className="w-4 h-4 text-gray-500" aria-hidden="true" />
            ) : (
              <Volume2 className="w-4 h-4 text-cyan-600 dark:text-cyan-400" aria-hidden="true" />
            )}
            <span>{muted ? 'Muted' : 'Sound On'}</span>
          </button>

          {ambulance && !ambulance.activeIncidentId && (
            <button
              type="button"
              onClick={toggleAvailability}
              className="px-3.5 py-2 rounded-xl bg-white hover:bg-gray-100 border border-gray-300 text-gray-800 dark:bg-slate-800 dark:hover:bg-slate-700 dark:border-slate-700 text-xs font-semibold dark:text-slate-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
            >
              Switch to {ambulance.status === 'OFFLINE' ? 'AVAILABLE' : 'OFFLINE'}
            </button>
          )}
        </div>
      </div>

      {error && (
        <div role="alert" className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-700 dark:bg-red-500/10 dark:border-red-500/40 dark:text-red-300 text-sm flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      <div className="grid lg:grid-cols-3 gap-6">
        <div className="lg:col-span-1 space-y-4">
          {!incident ? (
            <div className="bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 rounded-2xl p-6 shadow-sm text-center space-y-2">
              <p className="text-gray-900 dark:text-slate-200 font-semibold">Standby — No Active Dispatch</p>
              <p className="text-xs text-gray-600 dark:text-slate-400">
                Stay AVAILABLE to receive nearest SOS dispatch offers (20s response window).
              </p>
            </div>
          ) : (
            <div className="bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-xs uppercase tracking-wider text-gray-500 dark:text-slate-400">Dispatch Task</span>
                <StatusBadge status={incident.status} />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <div className="text-lg font-bold text-gray-900 dark:text-white">{incident.emergencyType}</div>
                  <SeverityBadge severity={incident.severity} />
                </div>
                <div className="text-xs text-gray-600 dark:text-slate-400 w-full">
                  {incident.address || 'Pinned Coordinates'}
                </div>
                {incident.notes && <p className="text-xs text-gray-700 dark:text-slate-300 mt-1">{incident.notes}</p>}
              </div>

              {incident.patientDetails &&
                (incident.patientDetails.ageGroup ||
                  incident.patientDetails.consciousness ||
                  incident.patientDetails.breathing) && (
                  <div className="p-3 rounded-xl bg-indigo-50 border border-indigo-200 dark:bg-indigo-500/10 dark:border-indigo-500/30 text-xs space-y-1">
                    <div className="font-semibold text-indigo-900 dark:text-indigo-200">
                      Patient Pre-Arrival Info
                    </div>
                    <div className="flex flex-wrap gap-2 text-[11px] text-indigo-800 dark:text-indigo-300">
                      {incident.patientDetails.ageGroup && <span>Age: {incident.patientDetails.ageGroup}</span>}
                      {incident.patientDetails.consciousness && (
                        <span>Consciousness: {incident.patientDetails.consciousness}</span>
                      )}
                      {incident.patientDetails.breathing && (
                        <span>Breathing: {incident.patientDetails.breathing}</span>
                      )}
                    </div>
                  </div>
                )}

              {eta && <div className="text-xs text-cyan-700 dark:text-cyan-300">{eta.label}</div>}

              {incident.status === 'OFFERED' && (
                <div
                  role="region"
                  aria-live="polite"
                  className="p-4 rounded-xl bg-orange-50 border border-orange-200 dark:bg-orange-500/10 dark:border-orange-500/40 space-y-3"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <div className="text-sm font-bold text-orange-950 dark:text-orange-100">
                        Incoming SOS Offer
                      </div>
                      <div className="text-xs text-orange-800 dark:text-orange-300">
                        Accept within {secondsLeft ?? 20}s before auto-reassignment
                      </div>
                    </div>
                    <CountdownRing secondsLeft={secondsLeft ?? 20} totalSeconds={20} label="Offer countdown" />
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={handleAccept}
                      className="py-3 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 dark:hover:bg-emerald-500 text-white text-sm font-bold flex items-center justify-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
                    >
                      <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                      Accept
                    </button>
                    <button
                      type="button"
                      onClick={handleDecline}
                      className="py-3 px-3 rounded-xl bg-gray-100 hover:bg-red-100 text-gray-800 hover:text-red-700 border border-gray-300 dark:bg-slate-800 dark:hover:bg-red-900 dark:text-slate-200 dark:border-slate-700 text-sm font-bold flex items-center justify-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400"
                    >
                      <X className="w-4 h-4" aria-hidden="true" />
                      Decline
                    </button>
                  </div>
                </div>
              )}

              {['ASSIGNED', 'ARRIVED', 'TRANSPORTING'].includes(incident.status) && (
                <div className="space-y-2.5 pt-2 border-t border-gray-200 dark:border-slate-800">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setSimulating((s) => !s)}
                      className="flex-1 py-2 px-3 rounded-xl bg-cyan-600 hover:bg-cyan-700 dark:hover:bg-cyan-500 text-white text-xs font-semibold flex items-center justify-center gap-1.5"
                    >
                      {simulating ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                      <span>{simulating ? 'Pause GPS Simulator' : 'Start GPS Simulator'}</span>
                    </button>
                  </div>

                  {incident.status === 'ASSIGNED' && (
                    <button
                      type="button"
                      onClick={() => handleStatusChange('ARRIVED')}
                      className="w-full py-2.5 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 dark:hover:bg-indigo-500 text-white text-sm font-semibold"
                    >
                      Mark Arrived at Scene
                    </button>
                  )}

                  {incident.status === 'ARRIVED' && (
                    <button
                      type="button"
                      onClick={() => handleStatusChange('TRANSPORTING')}
                      className="w-full py-2.5 px-3 rounded-xl bg-blue-600 hover:bg-blue-700 dark:hover:bg-blue-500 text-white text-sm font-semibold"
                    >
                      Start Transport to Hospital
                    </button>
                  )}

                  {incident.status === 'TRANSPORTING' && (
                    <button
                      type="button"
                      onClick={() => handleStatusChange('HANDED_OVER')}
                      className="w-full py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 dark:hover:bg-emerald-500 text-white text-sm font-semibold"
                    >
                      Complete Hospital Handover
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {incident && ['ASSIGNED', 'ARRIVED', 'TRANSPORTING'].includes(incident.status) && (
            <div className="bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-gray-900 dark:text-white flex items-center gap-1.5">
                  <Building2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  <span>Hospital Readiness</span>
                </h2>
                <div className="flex items-center gap-1.5">
                  <select
                    aria-label="Requested bed type"
                    value={bedType}
                    onChange={(e) => setBedType(e.target.value)}
                    className="text-xs px-2 py-1 rounded-lg bg-gray-50 border border-gray-300 text-gray-800 dark:bg-slate-950 dark:border-slate-700 dark:text-slate-200"
                  >
                    <option value="REGULAR">Regular Bed</option>
                    <option value="ICU">ICU Bed</option>
                  </select>
                  <button
                    type="button"
                    onClick={fetchRankedHospitals}
                    className="text-xs px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-emerald-300 dark:border-slate-700"
                  >
                    Rank Hospitals
                  </button>
                </div>
              </div>

              {incident.hospitalStatus !== 'NONE' && (
                <div className="text-xs p-2.5 rounded-lg bg-gray-50 border border-gray-200 text-gray-700 dark:bg-slate-950 dark:border-slate-800 dark:text-slate-300">
                  Hospital Status: <strong>{incident.hospitalStatus}</strong>
                  {incident.assignedHospitalId?.name && ` — ${incident.assignedHospitalId.name}`}
                  {incident.requestedHospitalId?.name &&
                    incident.hospitalStatus === 'REQUESTED' &&
                    ` — ${incident.requestedHospitalId.name}`}
                  {incident.hospitalStatus === 'NO_HOSPITAL' &&
                    ' — No suitable hospital auto-matched; use Rank Hospitals to override.'}
                </div>
              )}

              {hospitals.length > 0 && (
                <ul className="space-y-2 max-h-60 overflow-y-auto">
                  {hospitals.map((h) => {
                    const isCurrentReq =
                      incident.hospitalStatus === 'REQUESTED' &&
                      incident.requestedHospitalId?._id === h._id;
                    const isCurrentAssigned =
                      incident.hospitalStatus === 'ACCEPTED' &&
                      incident.assignedHospitalId?._id === h._id;
                    const hasOther =
                      (incident.hospitalStatus === 'REQUESTED' && !isCurrentReq) ||
                      (incident.hospitalStatus === 'ACCEPTED' && !isCurrentAssigned);
                    return (
                      <li
                        key={h._id}
                        className="p-2.5 rounded-xl bg-gray-50 border border-gray-200 dark:bg-slate-950 dark:border-slate-800 text-xs space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <div className="font-semibold text-gray-900 dark:text-slate-200">
                              {h.name}
                              {h.score !== undefined && (
                                <span className="ml-1.5 text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
                                  Score {h.score}
                                </span>
                              )}
                            </div>
                            <div className="text-gray-600 dark:text-slate-400">
                              {h.distanceKm} km • Beds: {h.freeBeds} • ICU: {h.freeIcuBeds}
                              {h.specialtyMatch ? ' • Specialty Match' : ''}
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={isCurrentReq || isCurrentAssigned}
                            onClick={() => requestHospital(h._id)}
                            className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 dark:hover:bg-emerald-500 disabled:opacity-40 text-white font-semibold shrink-0"
                          >
                            {isCurrentAssigned
                              ? 'Assigned'
                              : isCurrentReq
                              ? 'Requested'
                              : hasOther
                              ? 'Override'
                              : 'Request'}
                          </button>
                        </div>
                        {h.scoreBreakdown && (
                          <div
                            aria-label="Hospital score breakdown"
                            className="flex flex-wrap gap-1 text-[10px] text-gray-700 dark:text-slate-300"
                          >
                            <span className="px-1.5 py-0.5 rounded bg-white border border-gray-200 dark:bg-slate-900 dark:border-slate-700">
                              Dist: {h.scoreBreakdown.distanceScore}
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-white border border-gray-200 dark:bg-slate-900 dark:border-slate-700">
                              Beds: +{h.scoreBreakdown.bedsScore}
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-white border border-gray-200 dark:bg-slate-900 dark:border-slate-700">
                              ICU: +{h.scoreBreakdown.icuScore}
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-white border border-gray-200 dark:bg-slate-900 dark:border-slate-700">
                              Spec: +{h.scoreBreakdown.specialtyScore}
                            </span>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}
        </div>

        <div className="lg:col-span-2 space-y-2">
          <div className="text-xs text-gray-600 dark:text-slate-400 flex items-center gap-1.5">
            <Navigation className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />
            <span>Click anywhere on the map to manually reposition your simulated ambulance GPS.</span>
          </div>
          <LiveMap
            center={ambulance?.location?.coordinates || [83.305, 17.724]}
            incidentCoords={incident?.location?.coordinates || null}
            ambulanceCoords={ambulance?.location?.coordinates || null}
            ambulanceLabel={ambulance?.callSign || 'Ambulance'}
            hospitalCoords={incident?.assignedHospitalId?.location?.coordinates || null}
            hospitalLabel={incident?.assignedHospitalId?.name || 'Hospital'}
            routeGeometry={eta?.geometry || null}
            onSelectLocation={sendLocation}
            heightClass="h-[480px]"
          />
        </div>
      </div>
    </div>
  );
}
