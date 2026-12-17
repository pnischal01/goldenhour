export function CountdownRing({ secondsLeft, totalSeconds = 20, label = 'Offer timer' }) {
  const clamped = Math.max(0, Math.min(totalSeconds, Number(secondsLeft ?? 0)));
  const radius = 18;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - clamped / totalSeconds);

  return (
    <div
      role="timer"
      aria-label={`${label}: ${clamped} seconds remaining`}
      className="relative inline-flex items-center justify-center w-12 h-12 shrink-0"
    >
      <svg className="w-12 h-12 -rotate-90" viewBox="0 0 44 44" aria-hidden="true">
        <circle
          cx="22"
          cy="22"
          r={radius}
          fill="none"
          strokeWidth="4"
          className="stroke-gray-200 dark:stroke-slate-700"
        />
        <circle
          cx="22"
          cy="22"
          r={radius}
          fill="none"
          strokeWidth="4"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          className="stroke-orange-600 dark:stroke-orange-400 transition-all duration-300"
        />
      </svg>
      <span className="absolute text-xs font-bold text-gray-900 dark:text-white">{clamped}s</span>
    </div>
  );
}
