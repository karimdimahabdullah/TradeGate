import { useEffect, useRef, useState, type ReactNode } from 'react';
import './charts.css';

/** Tracks an element's width so charts draw in real pixels. Importing it also loads charts.css (without it SVG fills black). */
export function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.floor(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

/** Clean tick values (1, 2, 5 × 10^k) covering [min, max]. */
function ticks(min: number, max: number, count = 4): number[] {
  if (min === max) { min -= 1; max += 1; }
  const raw = (max - min) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * mag).find((s) => s >= raw)!;
  const out: number[] = [];
  const top = Math.ceil(max / step) * step; // scale always reaches past the highest value
  for (let v = Math.floor(min / step) * step; v <= top + step * 0.001; v += step) out.push(+v.toFixed(10));
  return out;
}

export interface Point { x: number | string; y: number; label: string }

/**
 * Single-series line chart (2px line, 10% area wash, zero baseline when the range crosses it,
 * hairline grid, crosshair + tooltip on hover/focus). A table elsewhere carries the same data.
 */
export function LineChart({ points, format, height = 220, title, summary }: {
  points: Point[]; format: (v: number) => string; height?: number; title: string; summary: string;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const pad = { l: 56, r: 16, t: 12, b: 26 };
  const ys = points.map((p) => p.y);
  const yt = ticks(Math.min(0, ...ys), Math.max(0, ...ys));
  const [y0, y1] = [yt[0], yt.at(-1)!];
  const iw = Math.max(0, width - pad.l - pad.r);
  const ih = height - pad.t - pad.b;
  const X = (i: number) => pad.l + (points.length < 2 ? iw / 2 : (i / (points.length - 1)) * iw);
  const Y = (v: number) => pad.t + ih - ((v - y0) / (y1 - y0 || 1)) * ih;
  const line = points.map((p, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)},${Y(p.y).toFixed(1)}`).join('');
  const base = Y(Math.min(Math.max(0, y0), y1));
  const area = points.length ? `${line}L${X(points.length - 1)},${base}L${X(0)},${base}Z` : '';
  const pick = (clientX: number, rect: DOMRect) => {
    if (!points.length) return;
    const i = Math.round(((clientX - rect.left - pad.l) / (iw || 1)) * (points.length - 1));
    setHover(Math.max(0, Math.min(points.length - 1, i)));
  };
  const h = hover != null ? points[hover] : null;
  const xLabels = points.length > 1 ? [0, Math.floor((points.length - 1) / 2), points.length - 1] : [0];

  return (
    <div ref={ref} className="chart" style={{ height }}>
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label={`${title}. ${summary}`}
          onPointerMove={(e) => pick(e.clientX, e.currentTarget.getBoundingClientRect())} onPointerLeave={() => setHover(null)}
          tabIndex={0} onKeyDown={(e) => {
            if (e.key === 'ArrowRight') setHover((v) => Math.min(points.length - 1, (v ?? -1) + 1));
            if (e.key === 'ArrowLeft') setHover((v) => Math.max(0, (v ?? points.length) - 1));
          }} onBlur={() => setHover(null)}>
          {yt.map((v) => (
            <g key={v}>
              <line x1={pad.l} x2={width - pad.r} y1={Y(v)} y2={Y(v)} className={v === 0 ? 'axis-zero' : 'grid'} />
              <text x={pad.l - 8} y={Y(v)} className="tick" textAnchor="end" dominantBaseline="middle">{format(v)}</text>
            </g>
          ))}
          {xLabels.map((i) => points[i] && (
            <text key={i} x={X(i)} y={height - 8} className="tick" textAnchor={i === 0 ? 'start' : i === points.length - 1 ? 'end' : 'middle'}>{points[i].x}</text>
          ))}
          <path d={area} className="area" />
          <path d={line} className="line" />
          {points.length > 0 && <circle cx={X(points.length - 1)} cy={Y(points.at(-1)!.y)} r={4} className="dot" />}
          {h && hover != null && (
            <g pointerEvents="none">
              <line x1={X(hover)} x2={X(hover)} y1={pad.t} y2={pad.t + ih} className="crosshair" />
              <circle cx={X(hover)} cy={Y(h.y)} r={5} className="dot" />
            </g>
          )}
        </svg>
      )}
      {h && hover != null && (
        <div className="tooltip" style={{ left: Math.min(Math.max(X(hover) - 70, 0), Math.max(width - 160, 0)), top: 4 }} role="status">
          <strong className="num">{format(h.y)}</strong>
          <span>{h.label}</span>
        </div>
      )}
    </div>
  );
}

/** Semicircle gauge split into win / breakeven / loss shares (text counts sit beside it). */
export function WinGauge({ wins, be, losses }: { wins: number; be: number; losses: number }) {
  const total = wins + be + losses || 1;
  const r = 34, c = Math.PI * r, full = 2 * Math.PI * r;
  const seg = (share: number, offset: number, cls: string) => share > 0 && (
    <circle r={r} cx={44} cy={44} className={cls} strokeDasharray={`${Math.max(share * c - 2, 0.5)} ${full}`} strokeDashoffset={-offset * c} />
  );
  return (
    <svg width={88} height={50} viewBox="0 0 88 50" aria-hidden className="gauge">
      <g transform="rotate(180 44 44)">
        <circle r={r} cx={44} cy={44} className="g-track" strokeDasharray={`${c} ${full}`} />
        {seg(wins / total, 0, 'g-win')}
        {seg(be / total, wins / total, 'g-be')}
        {seg(losses / total, (wins + be) / total, 'g-loss')}
      </g>
    </svg>
  );
}

/** Ring showing a 0–1 share (profit factor as gross-profit share). */
export function Ring({ share }: { share: number }) {
  const r = 18, c = 2 * Math.PI * r;
  return (
    <svg width={44} height={44} viewBox="0 0 44 44" aria-hidden className="gauge">
      <circle r={r} cx={22} cy={22} className="g-track" />
      <circle r={r} cx={22} cy={22} className="g-win" transform="rotate(-90 22 22)" strokeDasharray={`${share * c} ${c}`} />
    </svg>
  );
}

/** Horizontal bar list (one hue, or signed green/red): label · bar · value. */
export function BarList({ rows, format, tone = 'accent' }: {
  rows: { label: ReactNode; value: number; title?: string }[]; format: (v: number) => string; tone?: 'accent' | 'signed';
}) {
  const max = Math.max(...rows.map((r) => Math.abs(r.value)), 0) || 1;
  return (
    <ul className="barlist">
      {rows.map((r, i) => (
        <li key={i} title={r.title}>
          <span className="bl-label">{r.label}</span>
          <span className="bl-track"><span className={`bl-bar ${tone === 'signed' ? (r.value >= 0 ? 'pos' : 'neg') : ''}`} style={{ width: `${(Math.abs(r.value) / max) * 100}%` }} /></span>
          <span className="bl-value num">{format(r.value)}</span>
        </li>
      ))}
    </ul>
  );
}
