import { useEffect, useMemo, useRef, useState } from "react";
import type { SeriesPoint } from "../logic/selectors";

/**
 * Minimal SVG bar chart (single or grouped series) drawn to one linear scale.
 * Hover shows a tooltip per category; ticks are "nice" integers.
 */
export function BarChart({ data, series, height = 220, labelEvery }: {
  data: SeriesPoint[];
  series: { name: string; color: string }[];
  height?: number;
  labelEvery?: number;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(640);
  useEffect(() => {
    const el = wrap.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(260, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const H = height, padL = 34, padR = 8, padT = 12, padB = 26;
  const max = Math.max(1, ...data.flatMap((d) => d.values));
  const { ticks, top } = useMemo(() => niceTicks(max), [max]);
  const plotW = W - padL - padR, plotH = H - padT - padB;
  const band = plotW / Math.max(1, data.length);
  const groupW = Math.min(band * 0.72, series.length * 26);
  const gap = series.length > 1 ? 2 : 0;
  const barW = Math.max(2, (groupW - gap * (series.length - 1)) / series.length);
  const y = (v: number) => padT + plotH - (v / top) * plotH;
  const every = labelEvery ?? Math.max(1, Math.ceil(data.length / Math.max(3, Math.floor(W / 70))));

  return (
    <div className="chart" ref={wrap}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Bar chart: ${series.map((s) => s.name).join(" vs ")}`} onMouseLeave={() => setHover(null)}>
        {ticks.map((t) => (
          <g key={t}>
            <line className="gridline" x1={padL} x2={W - padR} y1={y(t)} y2={y(t)} />
            <text className="tick" x={padL - 8} y={y(t) + 3.5} textAnchor="end">{t}</text>
          </g>
        ))}
        {data.map((d, i) => {
          const gx = padL + i * band + (band - groupW) / 2;
          return (
            <g key={d.key} opacity={hover === null || hover === i ? 1 : 0.45} className="bar">
              {d.values.map((v, s) => {
                const x = gx + s * (barW + gap);
                const h = Math.max(0, y(0) - y(v));
                const r = Math.min(4, barW / 2, h);
                return v > 0 ? (
                  <path key={s} style={{ fill: series[s].color }}
                    d={`M${x},${y(0)} L${x},${y(v) + r} Q${x},${y(v)} ${x + r},${y(v)} L${x + barW - r},${y(v)} Q${x + barW},${y(v)} ${x + barW},${y(v) + r} L${x + barW},${y(0)} Z`} />
                ) : null;
              })}
              {i % every === 0 && <text className="tick" x={padL + i * band + band / 2} y={H - 8} textAnchor="middle">{d.label}</text>}
              <rect className="hit" x={padL + i * band} y={padT} width={band} height={plotH} onMouseEnter={() => setHover(i)} onTouchStart={() => setHover(i)} />
            </g>
          );
        })}
        <line x1={padL} x2={W - padR} y1={y(0)} y2={y(0)} style={{ stroke: "var(--border-strong)" }} />
      </svg>
      {hover !== null && data[hover] && (() => {
        const d = data[hover];
        const left = ((padL + hover * band + band / 2) / W) * 100;
        const topPx = y(Math.max(...d.values));
        return (
          <div className="chart-tip" style={{ left: `${Math.min(88, Math.max(12, left))}%`, top: topPx }}>
            <div style={{ opacity: 0.75, fontWeight: 500, marginBottom: 2 }}>{d.label}</div>
            {series.map((s, k) => <div key={s.name}><span className="sw" style={{ background: s.color }} />{s.name}: {d.values[k]}</div>)}
          </div>
        );
      })()}
    </div>
  );
}

function niceTicks(max: number): { ticks: number[]; top: number } {
  const raw = max / 4;
  const mag = Math.pow(10, Math.floor(Math.log10(Math.max(1, raw))));
  const step = Math.max(1, [1, 2, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? mag * 10);
  const top = Math.ceil(max / step) * step;
  const ticks: number[] = [];
  for (let t = 0; t <= top; t += step) ticks.push(t);
  return { ticks, top };
}

export function Legend({ series }: { series: { name: string; color: string }[] }) {
  return <div className="legend">{series.map((s) => <span key={s.name}><span className="swatch" style={{ background: s.color }} />{s.name}</span>)}</div>;
}
