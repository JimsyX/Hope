/** Anneau de progression (phase 13c) : le pourcentage est lu par les lecteurs d'écran. */
export function ProgressRing({ ratio, size = 56, label }: { ratio: number; size?: number; label?: string }) {
  const pct = Math.round(Math.max(0, Math.min(1, ratio)) * 100);
  const stroke = Math.max(4, Math.round(size / 9));
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  return (
    <svg className="ring" width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label ?? `Avancement ${pct} %`}>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" className="ring-track" strokeWidth={stroke} />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        className="ring-value"
        strokeWidth={stroke}
        strokeLinecap="round"
        strokeDasharray={`${(c * pct) / 100} ${c}`}
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
      />
      <text x="50%" y="50%" dominantBaseline="central" textAnchor="middle" className="ring-text" fontSize={Math.round(size / 4.2)}>
        {pct}%
      </text>
    </svg>
  );
}
