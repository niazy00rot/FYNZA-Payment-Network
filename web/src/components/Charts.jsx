import { useId } from 'react';

/** A smooth line with a soft area under it. No axes, no library. */
export function Sparkline({ values = [], height = 64, tone = 'var(--color-brand)', width = 320, strokeWidth = 2.2, fill = true }) {
  const id = useId().replace(/[:]/g, '');
  if (values.length < 2) return <div style={{ height }} />;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || Math.abs(max) || 1;
  const stepX = width / (values.length - 1);
  const pad = Math.max(10, height * 0.22);
  const points = values.map((value, index) => [index * stepX, height - pad - ((value - min) / span) * (height - pad * 2)]);
  // Catmull-Rom to cubic bezier, so the line reads as a trend and not a zigzag
  let d = `M${points[0][0]},${points[0][1]}`;
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[i - 1] ?? points[i];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[i + 2] ?? p2;
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += ` C${c1[0].toFixed(1)},${c1[1].toFixed(1)} ${c2[0].toFixed(1)},${c2[1].toFixed(1)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)}`;
  }
  const area = `${d} L${width},${height} L0,${height} Z`;
  // a flat week is a line, not a block: only fill when there is a real range
  const flat = max - min < Math.max(1, Math.abs(max) * 0.01);
  const last = points[points.length - 1];
  return (
    <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" style={{ width: '100%', height }} aria-hidden="true">
      <defs>
        <linearGradient id={`g${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={tone} stopOpacity="0.20" />
          <stop offset="100%" stopColor={tone} stopOpacity="0" />
        </linearGradient>
      </defs>
      {fill && !flat ? <path d={area} fill={`url(#g${id})`} /> : null}
      <path d={d} fill="none" stroke={tone} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" />
      {(!fill || flat) ? points.map((point, index) => <circle key={index} cx={point[0]} cy={point[1]} r="2.1" fill={tone} opacity={index === points.length - 1 ? 1 : 0.5} />) : null}
      <circle cx={last[0]} cy={last[1]} r="3.4" fill={tone} />
      <circle cx={last[0]} cy={last[1]} r="7" fill={tone} opacity="0.18" />
    </svg>
  );
}

/** Per-day volume: sent and received side by side, one bar pair per day. */
export function VolumeBars({ buckets = [], height = 122 }) {
  const max = Math.max(1, ...buckets.map((bucket) => Math.max(bucket.out, bucket.in)));
  return (
    <div className="flex items-end justify-between gap-2" style={{ height: height + 26 }}>
      {buckets.map((bucket) => {
        const outH = Math.round((bucket.out / max) * height);
        const inH = Math.round((bucket.in / max) * height);
        return (
          <div key={bucket.short} className="flex flex-1 flex-col items-center justify-end gap-1.5">
            <div className="flex h-full w-full items-end justify-center gap-[3px]" style={{ height }}>
              <div
                className="w-1/2 max-w-[13px] rounded-t-[4px] transition-[height] duration-500" style={{ height: Math.max(outH, bucket.out > 0 ? 4 : 2), opacity: bucket.out > 0 ? 1 : 0.18, background: "linear-gradient(to top, rgba(255,107,26,0.55), var(--color-brand))" }}
                title={`Sent ${bucket.out.toFixed(2)} EGP`}
              />
              <div
                className="w-1/2 max-w-[13px] rounded-t-[4px] transition-[height] duration-500" style={{ height: Math.max(inH, bucket.in > 0 ? 4 : 2), opacity: bucket.in > 0 ? 1 : 0.18, background: "linear-gradient(to top, rgba(255,198,26,0.55), var(--color-brand))" }}
                title={`Received ${bucket.in.toFixed(2)} EGP`}
              />
            </div>
            <span className="text-[11px] text-muted">{bucket.label}</span>
          </div>
        );
      })}
    </div>
  );
}

/** A compact key/value figure used in strips. */
export function Stat({ label, value, hint, tone = 'text-ink' }) {
  return (
    <div className="card p-4">
      <div className="eyebrow">{label}</div>
      <div className={`metric mt-1.5 min-h-[22px] text-[19px] font-bold ${tone}`}>{value}</div>
      {hint ? <div className="mt-1 text-[13px] text-muted">{hint}</div> : null}
    </div>
  );
}
