export function IncidentTimeline({ events = [] }) {
  if (!events.length) {
    return <p className="text-xs text-slate-500">No timeline events recorded yet.</p>;
  }

  return (
    <ol className="space-y-2.5 text-xs">
      {events.map((ev) => (
        <li
          key={ev._id || `${ev.eventType}-${ev.createdAt}`}
          className="flex items-start justify-between gap-3 border-l-2 border-slate-700 pl-3 py-0.5"
        >
          <div>
            <div className="font-semibold text-slate-200">{ev.eventType}</div>
            {(ev.fromStatus || ev.toStatus) && (
              <div className="text-slate-400">
                {ev.fromStatus || 'START'} &rarr; {ev.toStatus || ''}
              </div>
            )}
          </div>
          <time className="text-slate-500 shrink-0">
            {new Date(ev.createdAt).toLocaleTimeString()}
          </time>
        </li>
      ))}
    </ol>
  );
}
