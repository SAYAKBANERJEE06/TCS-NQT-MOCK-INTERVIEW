interface AudioBarsProps {
  level: number;
  active: boolean;
  tone?: 'accent' | 'emerald' | 'light';
  bars?: number;
}

export function AudioBars({ level, active, tone = 'accent', bars = 5 }: AudioBarsProps) {
  const colorClass =
    tone === 'light'
      ? 'bg-white'
      : tone === 'emerald'
        ? 'bg-emerald-600'
        : 'bg-[#1D4ED8]';

  const weights = [0.55, 0.9, 1.0, 0.78, 0.48, 0.85, 0.62];

  return (
    <div
      className="inline-flex items-center gap-[3px] h-4 shrink-0"
      aria-hidden="true"
    >
      {Array.from({ length: bars }).map((_, idx) => {
        const w = weights[idx % weights.length];
        const heightPct = active
          ? Math.max(24, Math.min(100, Math.round((0.28 + level * 0.95) * w * 100)))
          : 22;
        return (
          <span
            key={idx}
            className={`w-[3px] rounded-full transition-[height,opacity] duration-100 ${colorClass} ${
              active ? 'opacity-100' : 'opacity-35'
            }`}
            style={{ height: `${heightPct}%` }}
          />
        );
      })}
    </div>
  );
}
