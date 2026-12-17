import { AlertOctagon, AlertTriangle, Info } from 'lucide-react';

const SEVERITY_CONFIG = {
  CRITICAL: {
    icon: AlertOctagon,
    cls: 'bg-red-50 text-red-800 border-red-300 dark:bg-red-500/15 dark:text-red-300 dark:border-red-500/40',
  },
  HIGH: {
    icon: AlertTriangle,
    cls: 'bg-amber-50 text-amber-800 border-amber-300 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/40',
  },
  MODERATE: {
    icon: Info,
    cls: 'bg-sky-50 text-sky-800 border-sky-300 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/40',
  },
};

export function SeverityBadge({ severity = 'HIGH' }) {
  const cfg = SEVERITY_CONFIG[severity] || SEVERITY_CONFIG.HIGH;
  const Icon = cfg.icon;
  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold border ${cfg.cls}`}
    >
      <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>{severity}</span>
    </span>
  );
}
