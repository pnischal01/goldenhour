import { useState, useEffect, useCallback } from 'react';
import { Building2, CheckCircle2, X, BedDouble, AlertCircle, RefreshCw } from 'lucide-react';
import { apiFetch } from '../lib/api.js';
import { getSocket } from '../lib/socket.js';
import { StatusBadge } from '../components/StatusBadge.jsx';

export function HospitalPage() {
  const [hospital, setHospital] = useState(null);
  const [incidents, setIncidents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [savingCap, setSavingCap] = useState(false);

  const [freeBeds, setFreeBeds] = useState(0);
  const [freeIcuBeds, setFreeIcuBeds] = useState(0);
  const [accepting, setAccepting] = useState(true);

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
    return <div className="py-16 text-center text-slate-400">Loading hospital readiness console...</div>;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white flex items-center gap-2">
            <Building2 className="w-6 h-6 text-emerald-400" aria-hidden="true" />
            <span>{hospital?.name || 'Hospital Readiness Console'}</span>
          </h1>
          <p className="text-sm text-slate-400">
            {hospital?.address} • Specialties: {hospital?.specialties?.join(', ')}
          </p>
        </div>

        <button
          type="button"
          onClick={loadData}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 border border-slate-700"
        >
          <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Refresh</span>
        </button>
      </div>

      {error && (
        <div role="alert" className="p-3.5 rounded-xl bg-red-500/10 border border-red-500/40 text-red-300 text-sm flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      <div className="grid lg:grid-cols-3 gap-6">
        <form
          onSubmit={handleSaveCapacity}
          className="bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-4"
        >
          <h2 className="text-lg font-semibold text-white flex items-center gap-2">
            <BedDouble className="w-5 h-5 text-emerald-400" aria-hidden="true" />
            <span>Live Bed Capacity</span>
          </h2>

          <div>
            <label htmlFor="free-beds" className="block text-sm font-medium text-slate-300 mb-1">
              Free Regular Beds (max {hospital?.totalBeds ?? 0})
            </label>
            <input
              id="free-beds"
              type="number"
              min={0}
              max={hospital?.totalBeds ?? 100}
              value={freeBeds}
              onChange={(e) => setFreeBeds(e.target.value)}
              className="w-full px-3.5 py-2 rounded-xl bg-slate-950 border border-slate-700 text-white"
            />
          </div>

          <div>
            <label htmlFor="free-icu" className="block text-sm font-medium text-slate-300 mb-1">
              Free ICU Beds (max {hospital?.totalIcuBeds ?? 0})
            </label>
            <input
              id="free-icu"
              type="number"
              min={0}
              max={hospital?.totalIcuBeds ?? 100}
              value={freeIcuBeds}
              onChange={(e) => setFreeIcuBeds(e.target.value)}
              className="w-full px-3.5 py-2 rounded-xl bg-slate-950 border border-slate-700 text-white"
            />
          </div>

          <label className="flex items-center gap-2.5 text-sm text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={accepting}
              onChange={(e) => setAccepting(e.target.checked)}
              className="rounded border-slate-700 bg-slate-950 text-emerald-500"
            />
            <span>Accepting incoming ambulances</span>
          </label>

          <button
            type="submit"
            disabled={savingCap}
            className="w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white font-semibold text-sm transition"
          >
            {savingCap ? 'Saving...' : 'Update Capacity'}
          </button>
        </form>

        <div className="lg:col-span-2 bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-4">
          <h2 className="text-lg font-semibold text-white">Incoming &amp; Assigned Transfers</h2>

          {incidents.length === 0 ? (
            <div className="py-12 text-center text-slate-500 text-sm">
              No pending transfer requests or inbound ambulances.
            </div>
          ) : (
            <div className="space-y-3">
              {incidents.map((inc) => (
                <div
                  key={inc._id}
                  className="p-4 rounded-xl bg-slate-950 border border-slate-800 flex flex-wrap items-center justify-between gap-4"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-white">{inc.emergencyType}</span>
                      <StatusBadge status={inc.status} />
                      <span className="text-xs px-2 py-0.5 rounded bg-slate-800 text-slate-300">
                        {inc.bedReservedType} BED
                      </span>
                    </div>
                    <div className="text-xs text-slate-400">
                      Severity: {inc.severity} • Unit: {inc.assignedAmbulanceId?.callSign || 'Assigned'} •{' '}
                      Hospital Status: <strong className="text-slate-200">{inc.hospitalStatus}</strong>
                    </div>
                  </div>

                  {inc.hospitalStatus === 'REQUESTED' && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleRespond(inc._id, 'ACCEPT')}
                        className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        Accept &amp; Reserve Bed
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRespond(inc._id, 'DECLINE')}
                        className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-red-900 text-slate-200 text-xs font-semibold flex items-center gap-1"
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
