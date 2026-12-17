import { useState, useEffect, useCallback } from 'react';
import { Building2, CheckCircle2, X, BedDouble, AlertCircle, RefreshCw } from 'lucide-react';
import { apiFetch } from '../lib/api.js';
import { getSocket } from '../lib/socket.js';
import { StatusBadge } from '../components/StatusBadge.jsx';
import { SeverityBadge } from '../components/SeverityBadge.jsx';
import { CountdownRing } from '../components/CountdownRing.jsx';

export function HospitalPage() {
  const [hospital, setHospital] = useState(null);
  const [incidents, setIncidents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [savingCap, setSavingCap] = useState(false);

  const [freeBeds, setFreeBeds] = useState(0);
  const [freeIcuBeds, setFreeIcuBeds] = useState(0);
  const [accepting, setAccepting] = useState(true);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const loadData = useCallback(async () => {
    try {
      setError('');
      const data = await apiFetch('/api/hospitals/me');
      setHospital(data.hospital);
      setIncidents(data.incidents || []);
      if (data.hospital) {
        setFreeBeds(data.hospital.freeBeds);
        setFreeIcuBeds(data.hospital.freeIcuBeds);
        setAccepting(data.hospital.acceptingPatients);
      }
    } catch (err) {
      setError(err.message || 'Failed to load hospital dashboard');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const hasExpiredPending = incidents.some(
      (inc) =>
        inc.hospitalStatus === 'REQUESTED' &&
        inc.hospitalOfferExpiresAt &&
        new Date(inc.hospitalOfferExpiresAt).getTime() <= nowMs
    );
    if (!hasExpiredPending) return undefined;
    const timer = setTimeout(() => {
      loadData();
    }, 1200);
    return () => clearTimeout(timer);
  }, [incidents, nowMs, loadData]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    const socket = getSocket();
    if (!socket.connected) socket.connect();

    const handleHospitalRequest = () => {
      loadData();
    };

    socket.on('hospital:request', handleHospitalRequest);
    socket.on('incident:updated', handleHospitalRequest);
    return () => {
      socket.off('hospital:request', handleHospitalRequest);
      socket.off('incident:updated', handleHospitalRequest);
    };
  }, [loadData]);

  const handleSaveCapacity = async (e) => {
    e.preventDefault();
    if (!hospital) return;
    setError('');
    setSavingCap(true);
    try {
      const data = await apiFetch(`/api/hospitals/${hospital._id}/capacity`, {
        method: 'PATCH',
        body: {
          freeBeds: Number(freeBeds),
          freeIcuBeds: Number(freeIcuBeds),
          acceptingPatients: accepting,
        },
      });
      setHospital(data.hospital);
    } catch (err) {
      setError(err.message || 'Failed to update capacity');
    } finally {
      setSavingCap(false);
    }
  };

  const handleRespond = async (incidentId, decision) => {
    setError('');
    try {
      await apiFetch(`/api/incidents/${incidentId}/hospital-respond`, {
        method: 'POST',
        body: { decision },
      });
      await loadData();
    } catch (err) {
      setError(err.message || 'Failed to respond to request');
    }
  };

  if (loading) {
    return (
      <div className="py-16 text-center text-gray-500 dark:text-slate-400">
        Loading hospital readiness console...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white flex items-center gap-2">
            <Building2 className="w-6 h-6 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            <span>{hospital?.name || 'Hospital Readiness Console'}</span>
          </h1>
          <p className="text-sm text-gray-600 dark:text-slate-400">
            {hospital?.address} • Specialties: {hospital?.specialties?.join(', ')}
          </p>
        </div>

        <button
          type="button"
          onClick={loadData}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white hover:bg-gray-100 text-xs font-medium text-gray-700 border border-gray-300 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-200 dark:border-slate-700"
        >
          <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Refresh</span>
        </button>
      </div>

      {error && (
        <div role="alert" className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-700 dark:bg-red-500/10 dark:border-red-500/40 dark:text-red-300 text-sm flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      <div className="grid lg:grid-cols-3 gap-6">
        <form
          onSubmit={handleSaveCapacity}
          className="bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 rounded-2xl p-6 shadow-sm space-y-4"
        >
          <h2 className="text-lg font-semibold text-gray-900 dark:text-white flex items-center gap-2">
            <BedDouble className="w-5 h-5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            <span>Live Bed Capacity</span>
          </h2>

          <div>
            <label htmlFor="free-beds" className="block text-sm font-medium text-gray-700 dark:text-slate-300 mb-1">
              Free Regular Beds (max {hospital?.totalBeds ?? 0})
            </label>
            <input
              id="free-beds"
              type="number"
              min={0}
              max={hospital?.totalBeds ?? 100}
              value={freeBeds}
              onChange={(e) => setFreeBeds(e.target.value)}
              className="w-full px-3.5 py-2 rounded-xl bg-gray-50 border border-gray-300 text-gray-900 dark:bg-slate-950 dark:border-slate-700 dark:text-white"
            />
          </div>

          <div>
            <label htmlFor="free-icu" className="block text-sm font-medium text-gray-700 dark:text-slate-300 mb-1">
              Free ICU Beds (max {hospital?.totalIcuBeds ?? 0})
            </label>
            <input
              id="free-icu"
              type="number"
              min={0}
              max={hospital?.totalIcuBeds ?? 100}
              value={freeIcuBeds}
              onChange={(e) => setFreeIcuBeds(e.target.value)}
              className="w-full px-3.5 py-2 rounded-xl bg-gray-50 border border-gray-300 text-gray-900 dark:bg-slate-950 dark:border-slate-700 dark:text-white"
            />
          </div>

          <label className="flex items-center gap-2.5 text-sm text-gray-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={accepting}
              onChange={(e) => setAccepting(e.target.checked)}
              className="rounded border-gray-300 bg-white dark:border-slate-700 dark:bg-slate-950 text-emerald-600"
            />
            <span>Accepting incoming ambulances</span>
          </label>

          <button
            type="submit"
            disabled={savingCap}
            className="w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 dark:hover:bg-emerald-500 disabled:opacity-60 text-white font-semibold text-sm transition"
          >
            {savingCap ? 'Saving...' : 'Update Capacity'}
          </button>
        </form>

        <div className="lg:col-span-2 bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 rounded-2xl p-6 shadow-sm space-y-4">
          <h2 className="text-lg font-semibold text-gray-900 dark:text-white">Incoming &amp; Assigned Transfers</h2>

          {incidents.length === 0 ? (
            <div className="py-12 text-center text-gray-500 dark:text-slate-500 text-sm">
              No pending transfer requests or inbound ambulances.
            </div>
          ) : (
            <div className="space-y-3">
              {incidents.map((inc) => (
                <div
                  key={inc._id}
                  className="p-4 rounded-xl bg-gray-50 border border-gray-200 dark:bg-slate-950 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-gray-900 dark:text-white">{inc.emergencyType}</span>
                      <SeverityBadge severity={inc.severity} />
                      <StatusBadge status={inc.status} />
                      <span className="text-xs px-2 py-0.5 rounded bg-gray-200 text-gray-700 dark:bg-slate-800 dark:text-slate-300">
                        {inc.bedReservedType} BED
                      </span>
                    </div>
                    <div className="text-xs text-gray-600 dark:text-slate-400 flex items-center gap-2">
                      <span>
                        Unit: {inc.assignedAmbulanceId?.callSign || 'Assigned'} •{' '}
                        Hospital Status: <strong className="text-gray-900 dark:text-slate-200">{inc.hospitalStatus}</strong>
                      </span>
                      {inc.hospitalStatus === 'REQUESTED' && inc.hospitalOfferExpiresAt && (
                        <CountdownRing
                          secondsLeft={Math.max(
                            0,
                            Math.ceil((new Date(inc.hospitalOfferExpiresAt).getTime() - nowMs) / 1000)
                          )}
                          totalSeconds={20}
                          label="Hospital pre-alert countdown"
                        />
                      )}
                    </div>
                    {inc.patientDetails &&
                      (inc.patientDetails.ageGroup ||
                        inc.patientDetails.consciousness ||
                        inc.patientDetails.breathing) && (
                        <div className="flex flex-wrap gap-1.5 pt-1 text-[11px]">
                          {inc.patientDetails.ageGroup && (
                            <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-800 border border-indigo-200 dark:bg-indigo-500/15 dark:text-indigo-200 dark:border-indigo-500/30">
                              Age: {inc.patientDetails.ageGroup}
                            </span>
                          )}
                          {inc.patientDetails.consciousness && (
                            <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-800 border border-indigo-200 dark:bg-indigo-500/15 dark:text-indigo-200 dark:border-indigo-500/30">
                              Consciousness: {inc.patientDetails.consciousness}
                            </span>
                          )}
                          {inc.patientDetails.breathing && (
                            <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-800 border border-indigo-200 dark:bg-indigo-500/15 dark:text-indigo-200 dark:border-indigo-500/30">
                              Breathing: {inc.patientDetails.breathing}
                            </span>
                          )}
                        </div>
                      )}
                  </div>

                  {inc.hospitalStatus === 'REQUESTED' &&
                    !['HANDED_OVER', 'CANCELLED', 'NO_AMBULANCE'].includes(inc.status) && (
                      <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleRespond(inc._id, 'ACCEPT')}
                        className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 dark:hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        Accept &amp; Reserve Bed
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRespond(inc._id, 'DECLINE')}
                        className="px-3.5 py-2 rounded-xl bg-gray-100 hover:bg-red-100 text-gray-800 hover:text-red-700 border border-gray-300 dark:bg-slate-800 dark:hover:bg-red-900 dark:text-slate-200 dark:border-slate-700 text-xs font-semibold flex items-center gap-1"
                      >
                        <X className="w-4 h-4" />
                        Decline
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
