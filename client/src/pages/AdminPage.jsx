import { useState, useEffect, useCallback } from 'react';
import {
  Shield,
  RefreshCw,
  AlertCircle,
  Clock,
  Activity,
  Truck,
  Building2,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import { apiFetch } from '../lib/api.js';
import { getSocket } from '../lib/socket.js';
import { LiveMap } from '../components/LiveMap.jsx';
import { StatusBadge } from '../components/StatusBadge.jsx';
import { IncidentTimeline } from '../components/IncidentTimeline.jsx';

export function AdminPage() {
  const [analytics, setAnalytics] = useState(null);
  const [incidents, setIncidents] = useState([]);
  const [statusFilter, setStatusFilter] = useState('');
  const [selectedDetail, setSelectedDetail] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadDashboard = useCallback(async () => {
    try {
      setError('');
      const query = statusFilter ? `?status=${statusFilter}` : '';
      const [ana, incRes] = await Promise.all([
        apiFetch('/api/admin/analytics'),
        apiFetch(`/api/admin/incidents${query}`),
      ]);
      setAnalytics(ana);
      setIncidents(incRes.incidents || []);
    } catch (err) {
      setError(err.message || 'Failed to load admin analytics');
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  useEffect(() => {
    const socket = getSocket();
    if (!socket.connected) socket.connect();
    const handleUpdate = () => loadDashboard();
    socket.on('admin:update', handleUpdate);
    return () => {
      socket.off('admin:update', handleUpdate);
    };
  }, [loadDashboard]);

  const inspectIncident = async (id) => {
    try {
      const detail = await apiFetch(`/api/incidents/${id}`);
      setSelectedDetail(detail);
    } catch (err) {
      setError(err.message || 'Failed to load incident timeline');
    }
  };

  if (loading) {
    return <div className="py-16 text-center text-slate-400">Loading admin analytics...</div>;
  }

  const responseChartData = analytics
    ? [
        { stage: 'Dispatch Accept', seconds: analytics.responseTimes.avgDispatchAcceptSec },
        { stage: 'Scene Arrival', seconds: analytics.responseTimes.avgSceneArrivalSec },
        { stage: 'Transport', seconds: analytics.responseTimes.avgTransportSec },
        { stage: 'Total Handover', seconds: analytics.responseTimes.avgTotalHandoverSec },
      ]
    : [];

  const availableAmbs =
    analytics?.ambulanceStats?.find((s) => s.status === 'AVAILABLE')?.count || 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white flex items-center gap-2">
            <Shield className="w-6 h-6 text-amber-400" aria-hidden="true" />
            <span>Dispatch Command &amp; Analytics</span>
          </h1>
          <p className="text-sm text-slate-400">
            MongoDB aggregation metrics, response time breakdown, and incident hotspot map.
          </p>
        </div>

        <button
          type="button"
          onClick={loadDashboard}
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

      {analytics && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
            <div className="text-xs text-slate-400 flex items-center gap-1.5">
              <Activity className="w-3.5 h-3.5 text-red-400" />
              <span>Total Incidents</span>
            </div>
            <div className="text-2xl font-bold text-white mt-1">
              {analytics.responseTimes.totalIncidents}
            </div>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
            <div className="text-xs text-slate-400 flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-amber-400" />
              <span>Avg Dispatch Accept</span>
            </div>
            <div className="text-2xl font-bold text-white mt-1">
              {analytics.responseTimes.avgDispatchAcceptSec}s
            </div>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
            <div className="text-xs text-slate-400 flex items-center gap-1.5">
              <Truck className="w-3.5 h-3.5 text-cyan-400" />
              <span>Available Units</span>
            </div>
            <div className="text-2xl font-bold text-white mt-1">{availableAmbs}</div>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
            <div className="text-xs text-slate-400 flex items-center gap-1.5">
              <Building2 className="w-3.5 h-3.5 text-emerald-400" />
              <span>Free Beds / ICU</span>
            </div>
            <div className="text-2xl font-bold text-white mt-1">
              {analytics.hospitalTotals.freeBeds} / {analytics.hospitalTotals.freeIcuBeds}
            </div>
          </div>
        </div>
      )}

      <div className="grid lg:grid-cols-2 gap-6">
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5">
          <h2 className="text-sm font-semibold text-white mb-4">Incident Status Counts</h2>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={analytics?.statusCounts || []}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="status" stroke="#94a3b8" fontSize={11} />
                <YAxis stroke="#94a3b8" fontSize={11} allowDecimals={false} />
                <Tooltip
                  contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', color: '#f8fafc' }}
                />
                <Bar dataKey="count" fill="#ef4444" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5">
          <h2 className="text-sm font-semibold text-white mb-4">Average Response Times (seconds)</h2>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={responseChartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="stage" stroke="#94a3b8" fontSize={11} />
                <YAxis stroke="#94a3b8" fontSize={11} />
                <Tooltip
                  contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', color: '#f8fafc' }}
                />
                <Bar dataKey="seconds" fill="#06b6d4" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      <div className="grid lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-semibold text-white">All Incidents</h2>
            <select
              aria-label="Filter incidents by status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-xs text-slate-200"
            >
              <option value="">All Statuses</option>
              {[
                'REQUESTED',
                'OFFERED',
                'ASSIGNED',
                'ARRIVED',
                'TRANSPORTING',
                'HANDED_OVER',
                'CANCELLED',
                'NO_AMBULANCE',
              ].map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400">
                  <th className="pb-2 pr-3">Type</th>
                  <th className="pb-2 pr-3">Status</th>
                  <th className="pb-2 pr-3">Requester</th>
                  <th className="pb-2 pr-3">Unit</th>
                  <th className="pb-2 pr-3">Hospital</th>
                  <th className="pb-2">Audit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {incidents.map((inc) => (
                  <tr key={inc._id} className="hover:bg-slate-950/60">
                    <td className="py-2.5 pr-3 font-semibold text-slate-200">{inc.emergencyType}</td>
                    <td className="py-2.5 pr-3">
                      <StatusBadge status={inc.status} />
                    </td>
                    <td className="py-2.5 pr-3 text-slate-300">{inc.requesterId?.name || '-'}</td>
                    <td className="py-2.5 pr-3 text-cyan-300">
                      {inc.assignedAmbulanceId?.callSign || inc.offeredAmbulanceId?.callSign || '-'}
                    </td>
                    <td className="py-2.5 pr-3 text-emerald-300">
                      {inc.assignedHospitalId?.name || '-'}
                    </td>
                    <td className="py-2.5">
                      <button
                        type="button"
                        onClick={() => inspectIncident(inc._id)}
                        className="text-amber-400 hover:text-amber-300 font-medium"
                      >
                        Timeline
                      </button>
                    </td>
                  </tr>
                ))}
                {incidents.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-500">
                      No incidents matching filter.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="space-y-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3">
            <h2 className="text-sm font-semibold text-white">Incident Hotspot Map</h2>
            <LiveMap hotspots={analytics?.hotspots || []} heightClass="h-64" />
          </div>

          {selectedDetail && (
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-white">
                  Audit Timeline — {selectedDetail.incident.emergencyType}
                </h3>
                <button
                  type="button"
                  onClick={() => setSelectedDetail(null)}
                  className="text-xs text-slate-400 hover:text-white"
                >
                  Close
                </button>
              </div>
              <IncidentTimeline events={selectedDetail.events} />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
