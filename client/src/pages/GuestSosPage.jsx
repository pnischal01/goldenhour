import { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import {
  Siren,
  MapPin,
  Clock,
  XCircle,
  LocateFixed,
  AlertCircle,
  RefreshCw,
} from 'lucide-react';
import { apiFetch } from '../lib/api.js';
import { getSocket } from '../lib/socket.js';
import { LiveMap } from '../components/LiveMap.jsx';
import { StatusBadge } from '../components/StatusBadge.jsx';
import { SeverityBadge } from '../components/SeverityBadge.jsx';
import { CountdownRing } from '../components/CountdownRing.jsx';
import { IncidentTimeline } from '../components/IncidentTimeline.jsx';

const EMERGENCY_TYPES = [
  { value: 'CARDIAC', label: 'Cardiac Emergency' },
  { value: 'TRAUMA', label: 'Trauma / Injury' },
  { value: 'STROKE', label: 'Stroke / Neuro' },
  { value: 'RESPIRATORY', label: 'Respiratory Distress' },
  { value: 'OTHER', label: 'Other Medical Emergency' },
];

function getGuestSessionKey() {
  try {
    let key = window.sessionStorage.getItem('gh_guest_key');
    if (!key) {
      key = `g-${Math.random().toString(36).slice(2, 10)}`;
      window.sessionStorage.setItem('gh_guest_key', key);
    }
    return key;
  } catch {
    return 'guest-default';
  }
}

export function GuestSosPage() {
  const [incident, setIncident] = useState(null);
  const [eta, setEta] = useState(null);
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [coords, setCoords] = useState([83.3065, 17.7265]);
  const [geoStatus, setGeoStatus] = useState('Using default Visakhapatnam map pin (or click map / Locate Me).');
  const [emergencyType, setEmergencyType] = useState('CARDIAC');
  const [severity, setSeverity] = useState('HIGH');
  const [address, setAddress] = useState('Dwaraka Nagar, Visakhapatnam');
  const [notes, setNotes] = useState('');
  const [ageGroup, setAgeGroup] = useState('');
  const [consciousness, setConsciousness] = useState('');
  const [breathing, setBreathing] = useState('');
  const [secondsLeft, setSecondsLeft] = useState(null);

  const detectLocation = useCallback(() => {
    if (!navigator.geolocation) {
      setGeoStatus('Browser geolocation unavailable; click anywhere on the map to pin location.');
      return;
    }
    setGeoStatus('Detecting your browser GPS location...');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCoords([
          Number(pos.coords.longitude.toFixed(6)),
          Number(pos.coords.latitude.toFixed(6)),
        ]);
        setAddress('Browser GPS Location');
        setGeoStatus('Browser GPS location acquired (you can adjust on map).');
      },
      () => {
        setGeoStatus('Location permission declined/unavailable — click the map to set SOS pin.');
      },
      { timeout: 6000 }
    );
  }, []);

  const loadActive = useCallback(async () => {
    try {
      setError('');
      const data = await apiFetch('/api/guest/sos/active');
      setIncident(data.incident || null);
      setEta(data.eta || null);
      setEvents(data.events || []);
    } catch (err) {
      setError(err.message || 'Failed to check guest SOS status');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadActive();
    detectLocation();
  }, [loadActive, detectLocation]);

  useEffect(() => {
    if (!incident?._id) return undefined;
    const socket = getSocket();
    if (!socket.connected) socket.connect();

    const handleConnect = () => socket.emit('sync:active');
    const handleSync = (payload) => {
      if (!payload) return;
      if (payload.incident) setIncident(payload.incident);
      if (payload.eta !== undefined) setEta(payload.eta);
      if (payload.events) setEvents(payload.events);
    };
    const handleUpdated = (payload) => {
      if (!payload?.incident) return;
      setIncident(payload.incident);
      if (payload.eta !== undefined) setEta(payload.eta);
      apiFetch(`/api/incidents/${payload.incident._id}`)
        .then((d) => setEvents(d.events || []))
        .catch(() => {});
    };
    const handleLocation = (loc) => {
      setIncident((prev) => {
        if (!prev || prev._id !== loc.incidentId) return prev;
        const next = { ...prev };
        if (next.assignedAmbulanceId) {
          next.assignedAmbulanceId = {
            ...next.assignedAmbulanceId,
            location: { type: 'Point', coordinates: loc.coordinates },
          };
        }
        return next;
      });
      if (loc.eta !== undefined) setEta(loc.eta);
    };

    socket.on('connect', handleConnect);
    socket.on('incident:sync', handleSync);
    socket.on('incident:updated', handleUpdated);
    socket.on('incident:location', handleLocation);
    socket.emit('incident:join', { incidentId: incident._id });

    return () => {
      socket.off('connect', handleConnect);
      socket.off('incident:sync', handleSync);
      socket.off('incident:updated', handleUpdated);
      socket.off('incident:location', handleLocation);
    };
  }, [incident?._id]);

  useEffect(() => {
    if (incident?.status !== 'OFFERED' || !incident.offerExpiresAt) {
      setSecondsLeft(null);
      return undefined;
    }
    const tick = () => {
      setSecondsLeft(
        Math.max(0, Math.ceil((new Date(incident.offerExpiresAt).getTime() - Date.now()) / 1000))
      );
    };
    tick();
    const id = setInterval(tick, 500);
    return () => clearInterval(id);
  }, [incident?.status, incident?.offerExpiresAt]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const patientDetails = {};
      if (ageGroup) patientDetails.ageGroup = ageGroup;
      if (consciousness) patientDetails.consciousness = consciousness;
      if (breathing) patientDetails.breathing = breathing;

      const data = await apiFetch('/api/guest/sos', {
        method: 'POST',
        body: {
          lng: coords[0],
          lat: coords[1],
          emergencyType,
          severity,
          address,
          notes,
          guestKey: getGuestSessionKey(),
          ...(Object.keys(patientDetails).length > 0 ? { patientDetails } : {}),
        },
      });
      setIncident(data.incident);
      setEta(data.eta);
      const detail = await apiFetch(`/api/incidents/${data.incident._id}`);
      setEvents(detail.events || []);
    } catch (err) {
      setError(err.message || 'Unable to trigger Guest SOS');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancel = async () => {
    if (!incident) return;
    setError('');
    try {
      await apiFetch(`/api/incidents/${incident._id}/status`, {
        method: 'PATCH',
        body: { status: 'CANCELLED' },
      });
      await loadActive();
    } catch (err) {
      setError(err.message || 'Failed to cancel guest SOS');
    }
  };

  const activeAmb = incident?.assignedAmbulanceId || incident?.offeredAmbulanceId;
  const isTerminal =
    incident && ['HANDED_OVER', 'CANCELLED', 'NO_AMBULANCE'].includes(incident.status);

  if (loading) {
    return (
      <div className="py-16 text-center text-gray-500 dark:text-slate-400">
        Checking guest SOS session...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white flex items-center gap-2">
            <Siren className="w-6 h-6 text-red-600" aria-hidden="true" />
            <span>Guest SOS (No Registration Required)</span>
          </h1>
          <p className="text-sm text-gray-600 dark:text-slate-400">
            Issues a short-lived single-incident tracking session scoped exclusively to your SOS.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadActive}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white hover:bg-gray-100 text-xs font-medium text-gray-700 border border-gray-300 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-200 dark:border-slate-700"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Sync</span>
          </button>
          <Link
            to="/login"
            className="text-xs font-medium text-red-600 hover:text-red-700 dark:text-red-400 px-2"
          >
            Sign in instead
          </Link>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-700 dark:bg-red-500/10 dark:border-red-500/40 dark:text-red-300 text-sm flex items-center gap-2"
        >
          <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {!incident ? (
        <div className="grid lg:grid-cols-2 gap-6">
          <form
            onSubmit={handleSubmit}
            className="bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 rounded-2xl p-6 shadow-sm space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-gray-600 dark:text-slate-400">{geoStatus}</span>
              <button
                type="button"
                onClick={detectLocation}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-gray-100 hover:bg-gray-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs font-semibold text-gray-800 dark:text-slate-200 shrink-0"
              >
                <LocateFixed className="w-3.5 h-3.5 text-red-600" aria-hidden="true" />
                <span>Locate Me</span>
              </button>
            </div>

            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="guest-type" className="block text-sm font-medium text-gray-700 dark:text-slate-300 mb-1">
                  Emergency Type
                </label>
                <select
                  id="guest-type"
                  value={emergencyType}
                  onChange={(e) => setEmergencyType(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl bg-gray-50 border border-gray-300 text-gray-900 dark:bg-slate-950 dark:border-slate-700 dark:text-white"
                >
                  {EMERGENCY_TYPES.map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="guest-severity" className="block text-sm font-medium text-gray-700 dark:text-slate-300 mb-1">
                  Severity
                </label>
                <select
                  id="guest-severity"
                  value={severity}
                  onChange={(e) => setSeverity(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl bg-gray-50 border border-gray-300 text-gray-900 dark:bg-slate-950 dark:border-slate-700 dark:text-white"
                >
                  <option value="CRITICAL">CRITICAL</option>
                  <option value="HIGH">HIGH</option>
                  <option value="MODERATE">MODERATE</option>
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="guest-address" className="block text-sm font-medium text-gray-700 dark:text-slate-300 mb-1">
                Location / Landmark
              </label>
              <input
                id="guest-address"
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-gray-50 border border-gray-300 text-gray-900 dark:bg-slate-950 dark:border-slate-700 dark:text-white"
              />
            </div>

            <div>
              <label htmlFor="guest-notes" className="block text-sm font-medium text-gray-700 dark:text-slate-300 mb-1">
                Condition Notes (optional)
              </label>
              <textarea
                id="guest-notes"
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl bg-gray-50 border border-gray-300 text-gray-900 dark:bg-slate-950 dark:border-slate-700 dark:text-white"
              />
            </div>

            <fieldset className="p-3 rounded-xl bg-gray-50 dark:bg-slate-950 border border-gray-200 dark:border-slate-800 space-y-2">
              <legend className="text-xs font-semibold text-gray-700 dark:text-slate-300 px-1">
                Patient Pre-Arrival Details (optional)
              </legend>
              <div className="grid sm:grid-cols-3 gap-2">
                <select
                  aria-label="Guest patient age group"
                  value={ageGroup}
                  onChange={(e) => setAgeGroup(e.target.value)}
                  className="px-2.5 py-2 rounded-lg bg-white border border-gray-300 text-xs text-gray-900 dark:bg-slate-900 dark:border-slate-700 dark:text-white"
                >
                  <option value="">Age: Any</option>
                  <option value="INFANT">Infant</option>
                  <option value="CHILD">Child</option>
                  <option value="ADULT">Adult</option>
                  <option value="SENIOR">Senior</option>
                </select>
                <select
                  aria-label="Guest patient consciousness"
                  value={consciousness}
                  onChange={(e) => setConsciousness(e.target.value)}
                  className="px-2.5 py-2 rounded-lg bg-white border border-gray-300 text-xs text-gray-900 dark:bg-slate-900 dark:border-slate-700 dark:text-white"
                >
                  <option value="">Consciousness: Any</option>
                  <option value="ALERT">Alert</option>
                  <option value="VERBAL">Verbal</option>
                  <option value="PAIN">Pain</option>
                  <option value="UNRESPONSIVE">Unresponsive</option>
                </select>
                <select
                  aria-label="Guest patient breathing"
                  value={breathing}
                  onChange={(e) => setBreathing(e.target.value)}
                  className="px-2.5 py-2 rounded-lg bg-white border border-gray-300 text-xs text-gray-900 dark:bg-slate-900 dark:border-slate-700 dark:text-white"
                >
                  <option value="">Breathing: Any</option>
                  <option value="NORMAL">Normal</option>
                  <option value="LABORED">Labored</option>
                  <option value="ABSENT">Absent</option>
                </select>
              </div>
            </fieldset>

            <div className="flex items-center justify-between text-xs text-gray-600 dark:text-slate-400 bg-gray-50 dark:bg-slate-950 px-3 py-2 rounded-xl border border-gray-200 dark:border-slate-800">
              <span className="flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-red-600" aria-hidden="true" />
                Coordinates: {coords[1].toFixed(4)}, {coords[0].toFixed(4)}
              </span>
              <span>Click map fallback to adjust</span>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-4 px-5 rounded-2xl bg-red-600 hover:bg-red-700 dark:hover:bg-red-500 disabled:opacity-60 text-white text-base sm:text-lg font-extrabold tracking-wide shadow-xl shadow-red-600/30 flex items-center justify-center gap-2.5 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-red-400 transition"
            >
              <Siren className="w-5 h-5" aria-hidden="true" />
              <span>{submitting ? 'Dispatching Nearest Unit...' : 'SEND GUEST SOS (SIMULATION)'}</span>
            </button>
          </form>

          <LiveMap
            center={coords}
            incidentCoords={coords}
            onSelectLocation={(newCoords) => {
              setCoords(newCoords);
              setGeoStatus('Pin placed via interactive map fallback.');
            }}
            heightClass="h-[440px]"
          />
        </div>
      ) : (
        <div className="grid lg:grid-cols-3 gap-6">
          <div className="lg:col-span-1 space-y-4">
            <div className="bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-xs uppercase tracking-wider text-gray-500 dark:text-slate-400">
                  Guest Incident Status
                </span>
                <StatusBadge status={incident.status} />
              </div>

              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <div className="text-lg font-bold text-gray-900 dark:text-white">{incident.emergencyType}</div>
                  <SeverityBadge severity={incident.severity} />
                </div>
                <div className="text-xs text-gray-600 dark:text-slate-400">
                  {incident.address || 'Pinned location'}
                </div>
              </div>

              {incident.status === 'OFFERED' && secondsLeft !== null && (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 dark:bg-amber-500/10 dark:border-amber-500/30 dark:text-amber-200 text-xs flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2">
                    <Clock className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>
                      Awaiting unit <strong>{incident.offeredAmbulanceId?.callSign}</strong> ({secondsLeft}s)
                    </span>
                  </span>
                  <CountdownRing secondsLeft={secondsLeft} totalSeconds={20} label="Unit offer countdown" />
                </div>
              )}

              {activeAmb && (
                <div className="p-3 rounded-xl bg-gray-50 border border-gray-200 dark:bg-slate-950 dark:border-slate-800 space-y-1">
                  <div className="text-xs text-gray-500 dark:text-slate-400">Ambulance Unit</div>
                  <div className="text-sm font-semibold text-cyan-700 dark:text-cyan-300">
                    {activeAmb.callSign} ({activeAmb.vehicleType})
                  </div>
                  {eta && <div className="text-xs text-gray-700 dark:text-slate-300">{eta.label}</div>}
                </div>
              )}

              {['REQUESTED', 'OFFERED', 'ASSIGNED', 'ARRIVED', 'NO_AMBULANCE'].includes(incident.status) && (
                <button
                  type="button"
                  onClick={handleCancel}
                  className="w-full py-2 px-3 rounded-xl bg-gray-100 hover:bg-red-50 hover:text-red-700 border border-gray-300 dark:bg-slate-800 dark:hover:bg-red-950 dark:hover:text-red-200 dark:border-slate-700 text-xs font-semibold flex items-center justify-center gap-1.5"
                >
                  <XCircle className="w-4 h-4" aria-hidden="true" />
                  <span>Cancel Guest SOS</span>
                </button>
              )}

              {isTerminal && (
                <button
                  type="button"
                  onClick={() => setIncident(null)}
                  className="w-full py-2.5 px-3 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-semibold"
                >
                  New Guest SOS
                </button>
              )}
            </div>

            <div className="bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm">
              <h2 className="text-sm font-semibold text-gray-900 dark:text-white mb-3">Dispatch Timeline</h2>
              <IncidentTimeline events={events} />
            </div>
          </div>

          <div className="lg:col-span-2">
            <LiveMap
              center={incident.location?.coordinates}
              incidentCoords={incident.location?.coordinates}
              ambulanceCoords={activeAmb?.location?.coordinates}
              ambulanceLabel={activeAmb?.callSign || 'Ambulance'}
              hospitalCoords={incident.assignedHospitalId?.location?.coordinates}
              hospitalLabel={incident.assignedHospitalId?.name || 'Hospital'}
              routeGeometry={eta?.geometry || null}
              heightClass="h-[460px]"
            />
          </div>
        </div>
      )}
    </div>
  );
}
