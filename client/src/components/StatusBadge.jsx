const STATUS_STYLES = {
  REQUESTED: 'bg-amber-500/15 text-amber-300 border-amber-500/40',
  OFFERED: 'bg-orange-500/15 text-orange-300 border-orange-500/40',
  ASSIGNED: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/40',
  ARRIVED: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/40',
  TRANSPORTING: 'bg-blue-500/15 text-blue-300 border-blue-500/40',
  HANDED_OVER: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40',
  CANCELLED: 'bg-slate-700/40 text-slate-300 border-slate-600',
  NO_AMBULANCE: 'bg-red-500/15 text-red-300 border-red-500/40',
};

export function StatusBadge({ status }) {
  const cls = STATUS_STYLES[status] || 'bg-slate-800 text-slate-300 border-slate-700';
  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border ${cls}`}
    >
      {status}
    </span>
  );
}
