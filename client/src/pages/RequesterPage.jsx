import { useState, useEffect, useCallback } from 'react';
import { Siren, MapPin, Clock, XCircle, RefreshCw, AlertCircle } from 'lucide-react';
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

export function RequesterPage() {
  const [incident, setIncident] = useState(null);
  const [eta, setEta] = useState(null);
  const [events, setEvents] = useState([]);
  const [recent, setRecent] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [coords, setCoords] = useState([83.3065, 17.7265]);
  const [emergencyType, setEmergencyType] = useState('CARDIAC');
  const [severity, setSeverity] = useState('HIGH');
  const [address, setAddress] = useState('Dwaraka Nagar, Visakhapatnam');
  const [notes, setNotes] = useState('');
  const [ageGroup, setAgeGroup] = useState('');
  const [consciousness, setConsciousness] = useState('');
  const [breathing, setBreathing] = useState('');
  const [secondsLeft, setSecondsLeft] = useState(null);

  const fetchActive = useCallback(async () => {
    try {
      setError('');
      const data = await apiFetch('/api/incidents/active');
      setIncident(data.incident);
      setEta(data.eta);
      setRecent(data.recent || []);
      if (data.incident?._id) {
        const detail = await apiFetch(`/api/incidents/${data.incident._id}`);
        setEvents(detail.events || []);
      } else {
        setEvents([]);
      }
    } catch (err) {
      setError(err.message || 'Failed to load dispatch state');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchActive();
  }, [fetchActive]);

  useEffect(() => {
    const socket = getSocket();
    if (!socket.connected) socket.connect();

    const handleConnect = () => {
      socket.emit('sync:active');
    };
    const handleSync = (payload) => {
      if (!payload) return;
      setIncident(payload.incident || null);
      setEta(payload.eta || null);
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

    if (incident?._id) {
      socket.emit('incident:join', { incidentId: incident._id });
    }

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
    const updateCountdown = () => {
      const diff = Math.max(0, Math.ceil((new Date(incident.offerExpiresAt).getTime() - Date.now()) / 1000));
      setSecondsLeft(diff);
    };
    updateCountdown();
    const timer = setInterval(updateCountdown, 500);
    return () => clearInterval(timer);
  }, [incident?.status, incident?.offerExpiresAt]);

  const handleRequestSos = async (e) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const patientDetails = {};
      if (ageGroup) patientDetails.ageGroup = ageGroup;
      if (consciousness) patientDetails.consciousness = consciousness;
      if (breathing) patientDetails.breathing = breathing;

      const data = await apiFetch('/api/incidents', {
        method: 'POST',
        body: {
          lng: coords[0],
          lat: coords[1],
          emergencyType,
          severity,
          address,
          notes,
          ...(Object.keys(patientDetails).length > 0 ? { patientDetails } : {}),
        },
      });
      setIncident(data.incident);
      setEta(data.eta);
      const detail = await apiFetch(`/api/incidents/${data.incident._id}`);
      setEvents(detail.events || []);
    } catch (err) {
      setError(err.message || 'Failed to create SOS');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancel = async () => {
    if (!incident) return;
    setError('');
    try {
      const data = await apiFetch(`/api/incidents/${incident._id}/status`, {
        method: 'PATCH',
        body: { status: 'CANCELLED' },
      });
      setIncident(data.incident);
      await fetchActive();
    } catch (err) {
      setError(err.message || 'Unable to cancel incident');
    }
  };

  const activeAmb = incident?.assignedAmbulanceId || incident?.offeredAmbulanceId;
  const isTerminal =
    incident && ['HANDED_OVER', 'CANCELLED', 'NO_AMBULANCE'].includes(incident.status);
  const STEPS = ['REQUESTED', 'OFFERED', 'ASSIGNED', 'ARRIVED', 'TRANSPORTING', 'HANDED_OVER'];
  const currentStepIdx = incident ? STEPS.indexOf(incident.status) : -1;

  if (loading) {
    return (
      <div className="py-16 text-center text-gray-500 dark:text-slate-400">
        Loading emergency dispatch console...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Citizen SOS Console</h1>
          <p className="text-sm text-gray-600 dark:text-slate-400">
            Request simulated emergency ambulance dispatch and track live arrival.
          </p>
        </div>
        <button
          type="button"
          onClick={fetchActive}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white hover:bg-gray-100 text-xs font-medium text-gray-700 border border-gray-300 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-200 dark:border-slate-700"
        >
          <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Sync</span>
        </button>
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
            onSubmit={handleRequestSos}
            className="bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 rounded-2xl p-6 shadow-sm space-y-4"
          >
            <h2 className="text-lg font-semibold text-gray-900 dark:text-white flex items-center gap-2">
              <Siren className="w-5 h-5 text-red-600 dark:text-red-500" aria-hidden="true" />
              <span>Trigger Simulated SOS</span>
            </h2>

            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="sos-type" className="block text-sm font-medium text-gray-700 dark:text-slate-300 mb-1">
                  Emergency Type
                </label>
                <select
                  id="sos-type"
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
                <label htmlFor="sos-severity" className="block text-sm font-medium text-gray-700 dark:text-slate-300 mb-1">
                  Severity
                </label>
                <select
                  id="sos-severity"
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
              <label htmlFor="sos-address" className="block text-sm font-medium text-gray-700 dark:text-slate-300 mb-1">
                Location / Landmark
              </label>
              <input
                id="sos-address"
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Street intersection or landmark"
                className="w-full px-3.5 py-2.5 rounded-xl bg-gray-50 border border-gray-300 text-gray-900 dark:bg-slate-950 dark:border-slate-700 dark:text-white"
              />
            </div>

            <div>
              <label htmlFor="sos-notes" className="block text-sm font-medium text-gray-700 dark:text-slate-300 mb-1">
                Symptoms / Dispatch Notes
              </label>
              <textarea
                id="sos-notes"
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Optional patient condition notes..."
                className="w-full px-3.5 py-2 rounded-xl bg-gray-50 border border-gray-300 text-gray-900 dark:bg-slate-950 dark:border-slate-700 dark:text-white"
              />
            </div>

            <fieldset className="p-3.5 rounded-xl bg-gray-50 dark:bg-slate-950 border border-gray-200 dark:border-slate-800 space-y-2.5">
              <legend className="text-xs font-semibold text-gray-700 dark:text-slate-300 px-1">
                Patient Pre-Arrival Details (optional — shared only with assigned unit &amp; hospital)
              </legend>
              <div className="grid sm:grid-cols-3 gap-2.5">
                <div>
                  <label htmlFor="sos-age" className="block text-[11px] text-gray-600 dark:text-slate-400 mb-1">
                    Age Group
                  </label>
                  <select
                    id="sos-age"
                    value={ageGroup}
                    onChange={(e) => setAgeGroup(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-lg bg-white border border-gray-300 text-xs text-gray-900 dark:bg-slate-900 dark:border-slate-700 dark:text-white"
                  >
                    <option value="">Unspecified</option>
                    <option value="INFANT">Infant</option>
                    <option value="CHILD">Child</option>
                    <option value="ADULT">Adult</option>
                    <option value="SENIOR">Senior</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="sos-consciousness" className="block text-[11px] text-gray-600 dark:text-slate-400 mb-1">
                    Consciousness
                  </label>
                  <select
                    id="sos-consciousness"
                    value={consciousness}
                    onChange={(e) => setConsciousness(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-lg bg-white border border-gray-300 text-xs text-gray-900 dark:bg-slate-900 dark:border-slate-700 dark:text-white"
                  >
                    <option value="">Unspecified</option>
                    <option value="ALERT">Alert</option>
                    <option value="VERBAL">Verbal</option>
                    <option value="PAIN">Pain</option>
                    <option value="UNRESPONSIVE">Unresponsive</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="sos-breathing" className="block text-[11px] text-gray-600 dark:text-slate-400 mb-1">
                    Breathing
                  </label>
                  <select
                    id="sos-breathing"
                    value={breathing}
                    onChange={(e) => setBreathing(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-lg bg-white border border-gray-300 text-xs text-gray-900 dark:bg-slate-900 dark:border-slate-700 dark:text-white"
                  >
                    <option value="">Unspecified</option>
                    <option value="NORMAL">Normal</option>
                    <option value="LABORED">Labored</option>
                    <option value="ABSENT">Absent</option>
                  </select>
                </div>
              </div>
            </fieldset>

            <div className="flex items-center justify-between text-xs text-gray-600 dark:text-slate-400 bg-gray-50 dark:bg-slate-950 px-3 py-2 rounded-xl border border-gray-200 dark:border-slate-800">
              <span className="flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-red-600 dark:text-red-400" aria-hidden="true" />
                Coordinates: {coords[1].toFixed(4)}, {coords[0].toFixed(4)}
              </span>
              <span>Click map to adjust</span>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-4 px-5 rounded-2xl bg-red-600 hover:bg-red-700 dark:hover:bg-red-500 disabled:opacity-60 text-white text-base sm:text-lg font-extrabold tracking-wide shadow-xl shadow-red-600/30 flex items-center justify-center gap-2.5 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-red-400 transition"
            >
              <Siren className="w-5 h-5" aria-hidden="true" />
              <span>
                {submitting ? 'Dispatching Nearest Ambulance...' : 'REQUEST AMBULANCE (SIMULATION)'}
              </span>
            </button>
          </form>

          <div className="space-y-4">
            <LiveMap
              center={coords}
              incidentCoords={coords}
              onSelectLocation={setCoords}
              heightClass="h-96"
            />
            {recent.length > 0 && (
              <div className="bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 rounded-2xl p-4 shadow-sm">
                <h3 className="text-sm font-semibold text-gray-900 dark:text-slate-200 mb-2">Recent Simulations</h3>
                <ul className="space-y-2 text-xs">
                  {recent.map((r) => (
                    <li key={r._id} className="flex items-center justify-between text-gray-600 dark:text-slate-400">
                      <span>
                        {r.emergencyType} • {r.address || 'Pinned location'}
                      </span>
                      <StatusBadge status={r.status} />
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="grid lg:grid-cols-3 gap-6">
          <div className="lg:col-span-1 space-y-4">
            <div className="bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-xs uppercase tracking-wider text-gray-500 dark:text-slate-400">Incident Status</span>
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

              {currentStepIdx >= 0 && (
                <div aria-label="Dispatch progress" className="grid grid-cols-6 gap-1 pt-1">
                  {STEPS.map((st, idx) => (
                    <div key={st} className="space-y-1">
                      <div
                        className={`h-1.5 rounded-full ${
                          idx <= currentStepIdx ? 'bg-red-600 dark:bg-red-500' : 'bg-gray-200 dark:bg-slate-800'
                        }`}
                      />
                      <div className="text-[9px] text-center text-gray-500 dark:text-slate-400 truncate">
                        {st.replace('_', ' ')}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {incident.status === 'OFFERED' && secondsLeft !== null && (
                <div
                  role="region"
                  aria-live="polite"
                  className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 dark:bg-amber-500/10 dark:border-amber-500/30 dark:text-amber-200 text-xs flex items-center justify-between gap-2"
                >
                  <span className="flex items-center gap-2">
                    <Clock className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" aria-hidden="true" />
                    <span>
                      Awaiting unit <strong>{incident.offeredAmbulanceId?.callSign}</strong> ({secondsLeft}s before auto-reassignment)
                    </span>
                  </span>
                  <CountdownRing secondsLeft={secondsLeft} totalSeconds={20} label="Unit offer countdown" />
                </div>
              )}

              {incident.status === 'NO_AMBULANCE' && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 dark:bg-red-500/10 dark:border-red-500/40 dark:text-red-200 text-xs space-y-1">
                  <div>
                    No ambulances are currently available.
                    {incident.retryCount < incident.maxRetries
                      ? ` Queued for automatic retry when a unit frees up (${incident.retryCount}/${incident.maxRetries} retries used).`
                      : ` Automatic retry limit reached (${incident.retryCount}/${incident.maxRetries}).`}
                  </div>
                </div>
              )}

              {incident.patientDetails &&
                (incident.patientDetails.ageGroup ||
                  incident.patientDetails.consciousness ||
                  incident.patientDetails.breathing) && (
                  <div className="p-3 rounded-xl bg-gray-50 border border-gray-200 dark:bg-slate-950 dark:border-slate-800 text-xs space-y-1">
                    <div className="font-semibold text-gray-700 dark:text-slate-300">Patient Pre-Arrival</div>
                    <div className="flex flex-wrap gap-1.5 text-[11px] text-gray-600 dark:text-slate-400">
                      {incident.patientDetails.ageGroup && <span>Age: {incident.patientDetails.ageGroup}</span>}
                      {incident.patientDetails.consciousness && (
                        <span>• Consciousness: {incident.patientDetails.consciousness}</span>
                      )}
                      {incident.patientDetails.breathing && (
                        <span>• Breathing: {incident.patientDetails.breathing}</span>
                      )}
                    </div>
                  </div>
                )}

              {activeAmb && (
                <div className="p-3.5 rounded-xl bg-gray-50 border border-gray-200 dark:bg-slate-950 dark:border-slate-800 space-y-1">
                  <div className="text-xs text-gray-500 dark:text-slate-400">Ambulance Unit</div>
                  <div className="text-sm font-semibold text-cyan-700 dark:text-cyan-300">
                    {activeAmb.callSign} ({activeAmb.vehicleType})
                  </div>
                  {eta && (
                    <div className="text-xs text-gray-700 dark:text-slate-300 mt-1">
                      {eta.label}
                    </div>
                  )}
                </div>
              )}

              {incident.assignedHospitalId && (
                <div className="p-3.5 rounded-xl bg-gray-50 border border-gray-200 dark:bg-slate-950 dark:border-slate-800 space-y-1">
                  <div className="text-xs text-gray-500 dark:text-slate-400">Destination Hospital</div>
                  <div className="text-sm font-semibold text-emerald-700 dark:text-emerald-300">
                    {incident.assignedHospitalId.name}
                  </div>
                  <div className="text-xs text-gray-600 dark:text-slate-400">
                    Bed Reserved: {incident.bedReservedType}
                  </div>
                </div>
              )}

              {!incident.assignedHospitalId && incident.hospitalStatus === 'REQUESTED' && incident.requestedHospitalId && (
                <div className="p-3.5 rounded-xl bg-gray-50 border border-gray-200 dark:bg-slate-950 dark:border-slate-800 space-y-1">
                  <div className="text-xs text-gray-500 dark:text-slate-400">Hospital Pre-Alert Pending</div>
                  <div className="text-sm font-semibold text-amber-700 dark:text-amber-300">
                    {incident.requestedHospitalId.name}
                  </div>
                  <div className="text-xs text-gray-600 dark:text-slate-400">
                    Awaiting {incident.bedReservedType} bed confirmation
                  </div>
                </div>
              )}

              {incident.hospitalStatus === 'NO_HOSPITAL' && (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 dark:bg-amber-500/10 dark:border-amber-500/30 dark:text-amber-200 text-xs">
                  No suitable hospital auto-confirmed yet; assigned unit is coordinating destination.
                </div>
              )}

              {['REQUESTED', 'OFFERED', 'ASSIGNED', 'ARRIVED', 'NO_AMBULANCE'].includes(incident.status) && (
                <button
                  type="button"
                  onClick={handleCancel}
                  className="w-full py-2 px-3 rounded-xl bg-gray-100 hover:bg-red-50 hover:text-red-700 border border-gray-300 dark:bg-slate-800 dark:hover:bg-red-950 dark:hover:text-red-200 dark:border-slate-700 text-xs font-semibold flex items-center justify-center gap-1.5 transition"
                >
                  <XCircle className="w-4 h-4" aria-hidden="true" />
                  <span>Cancel Request</span>
                </button>
              )}

              {isTerminal && (
                <button
                  type="button"
                  onClick={() => {
                    setIncident(null);
                    setEta(null);
                    setEvents([]);
                    fetchActive();
                  }}
                  className="w-full py-2.5 px-3 rounded-xl bg-red-600 hover:bg-red-700 dark:hover:bg-red-500 text-white text-xs font-semibold transition"
                >
                  New SOS Request
                </button>
              )}
            </div>

            <div className="bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm">
              <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-3">Dispatch Timeline</h3>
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
