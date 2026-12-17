import { useState, useEffect, useCallback } from 'react';
import {
  Shield,
  RefreshCw,
  AlertCircle,
  Clock,
  Activity,
  Truck,
  Building2,
  PlayCircle,
  CheckCircle2,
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
import { useTheme } from '../context/ThemeContext.jsx';
import { LiveMap } from '../components/LiveMap.jsx';
import { StatusBadge } from '../components/StatusBadge.jsx';
import { SeverityBadge } from '../components/SeverityBadge.jsx';
import { IncidentTimeline } from '../components/IncidentTimeline.jsx';

export function AdminPage() {
  const { theme } = useTheme();
  const [analytics, setAnalytics] = useState(null);
  const [incidents, setIncidents] = useState([]);
  const [statusFilter, setStatusFilter] = useState('');
  const [selectedDetail, setSelectedDetail] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [demoEnabled, setDemoEnabled] = useState(false);
  const [runningDemo, setRunningDemo] = useState(false);
  const [demoResult, setDemoResult] = useState(null);

  useEffect(() => {
    apiFetch('/api/health')
      .then((h) => setDemoEnabled(Boolean(h.demoModeEnabled)))
      .catch(() => {});
  }, []);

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

  const handleRunDemo = async () => {
    setError('');
    setRunningDemo(true);
    try {
      const res = await apiFetch('/api/admin/demo/run', { method: 'POST' });
      setDemoResult(res);
      setSelectedDetail({ incident: res.incident, events: res.events });
      await loadDashboard();
    } catch (err) {
      setError(err.message || 'Failed to run demo mode');
    } finally {
      setRunningDemo(false);
    }
  };

  if (loading) {
    return (
      <div className="py-16 text-center text-gray-500 dark:text-slate-400">
        Loading admin analytics...
      </div>
    );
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

  const isDark = theme === 'dark';
  const gridStroke = isDark ? '#1e293b' : '#e5e7eb';
  const axisStroke = isDark ? '#94a3b8' : '#4b5563';
  const tooltipStyle = isDark
    ? { backgroundColor: '#0f172a', borderColor: '#334155', color: '#f8fafc' }
    : { backgroundColor: '#ffffff', borderColor: '#e5e7eb', color: '#111827' };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white flex items-center gap-2">
            <Shield className="w-6 h-6 text-amber-600 dark:text-amber-400" aria-hidden="true" />
            <span>Dispatch Command &amp; Analytics</span>
          </h1>
          <p className="text-sm text-gray-600 dark:text-slate-400">
            MongoDB aggregation metrics, response time breakdown, and incident hotspot map.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {demoEnabled && (
            <button
              type="button"
              disabled={runningDemo}
              onClick={handleRunDemo}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-60 text-xs font-semibold text-white transition"
            >
              <PlayCircle className="w-4 h-4" aria-hidden="true" />
              <span>{runningDemo ? 'Running Demo...' : 'Run Guided Demo'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={loadDashboard}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white hover:bg-gray-100 text-xs font-medium text-gray-700 border border-gray-300 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-200 dark:border-slate-700"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {demoResult && (
        <section
          aria-label="Guided demo run summary"
          className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 dark:bg-emerald-500/10 dark:border-emerald-500/30 space-y-2"
        >
          <div className="text-sm font-semibold text-emerald-900 dark:text-emerald-200 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            <span>Guided Demo Completed (Tagged Demo Data Only)</span>
          </div>
          <ol className="grid sm:grid-cols-2 lg:grid-cols-5 gap-2 text-xs">
            {demoResult.steps.map((s, idx) => (
              <li
                key={s.step}
                className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-emerald-200 dark:border-slate-800"
              >
                <div className="font-bold text-emerald-700 dark:text-emerald-400">
                  {idx + 1}. {s.step.replace(/_/g, ' ')}
                </div>
                <div className="text-gray-700 dark:text-slate-300 mt-0.5">{s.detail}</div>
              </li>
            ))}
          </ol>
        </section>
      )}

      {error && (
        <div role="alert" className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-700 dark:bg-red-500/10 dark:border-red-500/40 dark:text-red-300 text-sm flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {analytics && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 rounded-2xl p-4 shadow-sm">
            <div className="text-xs text-gray-500 dark:text-slate-400 flex items-center gap-1.5">
              <Activity className="w-3.5 h-3.5 text-red-600 dark:text-red-400" />
              <span>Total Incidents</span>
            </div>
            <div className="text-2xl font-bold text-gray-900 dark:text-white mt-1">
              {analytics.responseTimes.totalIncidents}
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 rounded-2xl p-4 shadow-sm">
            <div className="text-xs text-gray-500 dark:text-slate-400 flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
              <span>Avg Dispatch Accept</span>
            </div>
            <div className="text-2xl font-bold text-gray-900 dark:text-white mt-1">
              {analytics.responseTimes.avgDispatchAcceptSec}s
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 rounded-2xl p-4 shadow-sm">
            <div className="text-xs text-gray-500 dark:text-slate-400 flex items-center gap-1.5">
              <Truck className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />
              <span>Available Units</span>
            </div>
            <div className="text-2xl font-bold text-gray-900 dark:text-white mt-1">{availableAmbs}</div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 rounded-2xl p-4 shadow-sm">
            <div className="text-xs text-gray-500 dark:text-slate-400 flex items-center gap-1.5">
              <Building2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              <span>Free Beds / ICU</span>
            </div>
            <div className="text-2xl font-bold text-gray-900 dark:text-white mt-1">
              {analytics.hospitalTotals.freeBeds} / {analytics.hospitalTotals.freeIcuBeds}
            </div>
          </div>
        </div>
      )}

      <div className="grid lg:grid-cols-2 gap-6">
        <div className="bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm">
          <h2 className="text-sm font-semibold text-gray-900 dark:text-white mb-4">Incident Status Counts</h2>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={analytics?.statusCounts || []}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
                <XAxis dataKey="status" stroke={axisStroke} fontSize={11} />
                <YAxis stroke={axisStroke} fontSize={11} allowDecimals={false} />
                <Tooltip contentStyle={tooltipStyle} />
                <Bar dataKey="count" fill="#dc2626" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm">
          <h2 className="text-sm font-semibold text-gray-900 dark:text-white mb-4">Average Response Times (seconds)</h2>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={responseChartData}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
                <XAxis dataKey="stage" stroke={axisStroke} fontSize={11} />
                <YAxis stroke={axisStroke} fontSize={11} />
                <Tooltip contentStyle={tooltipStyle} />
                <Bar dataKey="seconds" fill="#0891b2" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      <div className="grid lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-semibold text-gray-900 dark:text-white">All Incidents</h2>
            <select
              aria-label="Filter incidents by status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-3 py-1.5 rounded-lg bg-gray-50 border border-gray-300 text-xs text-gray-800 dark:bg-slate-950 dark:border-slate-700 dark:text-slate-200"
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
                <tr className="border-b border-gray-200 dark:border-slate-800 text-gray-500 dark:text-slate-400">
                  <th className="pb-2 pr-3">Type</th>
                  <th className="pb-2 pr-3">Severity</th>
                  <th className="pb-2 pr-3">Status</th>
                  <th className="pb-2 pr-3">Requester</th>
                  <th className="pb-2 pr-3">Unit</th>
                  <th className="pb-2 pr-3">Hospital</th>
                  <th className="pb-2">Audit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200 dark:divide-slate-800/70">
                {incidents.map((inc) => (
                  <tr key={inc._id} className="hover:bg-gray-50 dark:hover:bg-slate-950/60">
                    <td className="py-2.5 pr-3 font-semibold text-gray-900 dark:text-slate-200">
                      {inc.emergencyType}
                      {inc.isDemo && (
                        <span className="ml-1.5 px-1.5 py-0.5 rounded bg-purple-100 text-purple-800 dark:bg-purple-500/20 dark:text-purple-200 text-[10px]">
                          DEMO
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 pr-3">
                      <SeverityBadge severity={inc.severity} />
                    </td>
                    <td className="py-2.5 pr-3">
                      <StatusBadge status={inc.status} />
                    </td>
                    <td className="py-2.5 pr-3 text-gray-700 dark:text-slate-300">{inc.requesterId?.name || '-'}</td>
                    <td className="py-2.5 pr-3 text-cyan-700 dark:text-cyan-300">
                      {inc.assignedAmbulanceId?.callSign || inc.offeredAmbulanceId?.callSign || '-'}
                    </td>
                    <td className="py-2.5 pr-3 text-emerald-700 dark:text-emerald-300">
                      {inc.assignedHospitalId?.name || '-'}
                    </td>
                    <td className="py-2.5">
                      <button
                        type="button"
                        onClick={() => inspectIncident(inc._id)}
                        className="text-amber-600 hover:text-amber-700 dark:text-amber-400 dark:hover:text-amber-300 font-medium"
                      >
                        Timeline
                      </button>
                    </td>
                  </tr>
                ))}
                {incidents.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-gray-500 dark:text-slate-500">
                      No incidents matching filter.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-3">
            <h2 className="text-sm font-semibold text-gray-900 dark:text-white">Incident Hotspot Map</h2>
            <LiveMap hotspots={analytics?.hotspots || []} heightClass="h-64" />
          </div>

          {selectedDetail && (
            <div className="bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-gray-900 dark:text-white">
                  Audit Timeline — {selectedDetail.incident.emergencyType}
                </h3>
                <button
                  type="button"
                  onClick={() => setSelectedDetail(null)}
                  className="text-xs text-gray-500 hover:text-gray-900 dark:text-slate-400 dark:hover:text-white"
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
