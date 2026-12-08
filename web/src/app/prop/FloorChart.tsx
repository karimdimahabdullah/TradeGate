import { useEffect, useRef, useState } from 'react';
import type { DayPoint } from '../../lib/prop';
import '../dashboard/charts.css';

/** Balance (line + wash), drawdown floor (dashed red), realized peak (dotted green), intraday low (ticks), breach days (red pins). */
export function FloorChart({ days, startBalance, format, height = 260 }: { days: DayPoint[]; startBalance: number; format: (v: number) => string; height?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [hover, setHover] = useState<number | null>(null);
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setWidth(Math.floor(e.contentRect.width)));
    if (ref.current) ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);

  const pad = { l: 72, r: 16, t: 14, b: 26 };
  const pts = [{ day: 'Start', open: startBalance, close: startBalance, low: startBalance, floor: days[0]?.floor ?? startBalance, peak: startBalance, breach: false }, ...days];
  const lo = Math.min(...pts.map((p) => Math.min(p.low, p.floor)));
  const hi = Math.max(...pts.map((p) => Math.max(p.peak, p.close)));
  const span = hi - lo || 1;
  const [y0, y1] = [lo - span * 0.08, hi + span * 0.08];
  const iw = Math.max(0, width - pad.l - pad.r);
  const ih = height - pad.t - pad.b;
  const X = (i: number) => pad.l + (pts.length < 2 ? iw / 2 : (i / (pts.length - 1)) * iw);
  const Y = (v: number) => pad.t + ih - ((v - y0) / (y1 - y0)) * ih;
  const path = (f: (p: DayPoint) => number, step = false) =>
    pts.map((p, i) => (i === 0 ? `M${X(0)},${Y(f(p))}` : step ? `H${X(i)}V${Y(f(p))}` : `L${X(i)},${Y(f(p))}`)).join('');
  const bal = path((p) => p.close);
  const area = `${bal}L${X(pts.length - 1)},${pad.t + ih}L${X(0)},${pad.t + ih}Z`;
  const ticks = [y0 + (y1 - y0) * 0.1, (y0 + y1) / 2, y1 - (y1 - y0) * 0.1];
  const h = hover != null ? pts[hover] : null;

  return (
    <div ref={ref} className="chart floor-chart" style={{ height }}>
      {width > 0 && (
        <svg width={width} height={height} role="img" tabIndex={0}
          aria-label={`Balance vs drawdown floor over ${days.length} trading days. Latest balance ${format(pts.at(-1)!.close)}, floor ${format(pts.at(-1)!.floor)}.`}
          onPointerMove={(e) => {
            const x = e.clientX - e.currentTarget.getBoundingClientRect().left - pad.l;
            setHover(Math.max(0, Math.min(pts.length - 1, Math.round((x / (iw || 1)) * (pts.length - 1)))));
          }}
          onPointerLeave={() => setHover(null)} onBlur={() => setHover(null)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowRight') setHover((v) => Math.min(pts.length - 1, (v ?? -1) + 1));
            if (e.key === 'ArrowLeft') setHover((v) => Math.max(0, (v ?? pts.length) - 1));
          }}>
          {ticks.map((v) => (
            <g key={v}>
              <line x1={pad.l} x2={width - pad.r} y1={Y(v)} y2={Y(v)} className="grid" />
              <text x={pad.l - 8} y={Y(v)} className="tick" textAnchor="end" dominantBaseline="middle">{format(v).replace(/\.\d\d$/, '')}</text>
            </g>
          ))}
          <text x={X(0)} y={height - 8} className="tick">{pts[1]?.day ?? ''}</text>
          {pts.length > 2 && <text x={X(pts.length - 1)} y={height - 8} className="tick" textAnchor="end">{pts.at(-1)!.day}</text>}
          <path d={area} className="area" />
          {pts.map((p, i) => i > 0 && p.low < p.close && <line key={`l${i}`} x1={X(i)} x2={X(i)} y1={Y(p.close)} y2={Y(p.low)} className="fc-low" />)}
          <path d={path((p) => p.peak, true)} className="fc-peak" />
          <path d={path((p) => p.floor, true)} className="fc-floor" />
          <path d={bal} className="line" />
          {pts.map((p, i) => p.breach && <circle key={`b${i}`} cx={X(i)} cy={Y(p.low)} r={5} className="fc-breach" />)}
          {h && hover != null && (
            <g pointerEvents="none">
              <line x1={X(hover)} x2={X(hover)} y1={pad.t} y2={pad.t + ih} className="crosshair" />
              <circle cx={X(hover)} cy={Y(h.close)} r={5} className="dot" />
            </g>
          )}
        </svg>
      )}
      <div className="fc-legend" aria-hidden>
        <span><i className="k-bal" />Balance</span><span><i className="k-floor" />Drawdown floor</span><span><i className="k-peak" />Peak</span>
        <span><i className="k-low" />Day low</span><span><i className="k-breach" />Daily-loss breach</span>
      </div>
      {h && hover != null && (
        <div className="tooltip" role="status" style={{ left: Math.min(Math.max(X(hover) - 80, 0), Math.max(width - 190, 0)), top: 4 }}>
          <strong>{h.day}</strong>
          <span>Balance <b className="num">{format(h.close)}</b></span>
          <span>Floor <b className="num">{format(h.floor)}</b> · buffer <b className="num">{format(h.close - h.floor)}</b></span>
          {h.low < h.close && <span>Day low <b className="num">{format(h.low)}</b></span>}
          {h.breach && <span className="bad">Daily loss limit breached</span>}
        </div>
      )}
    </div>
  );
}
