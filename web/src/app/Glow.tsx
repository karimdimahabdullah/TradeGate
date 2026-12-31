// The bar of the glowing cards (glow.css): it flows from the start to where you are, then stars and sparks pop out there.
import type { CSSProperties } from 'react';
import './glow.css';

// What pops out where the bar arrives: x, y, turn, colour, star or dot.
const SPARKS: [number, number, number, string, boolean][] = [
  [-30, -20, -80, 'var(--pb-gold)', true], [-13, -31, 50, 'var(--tone)', false], [7, -34, 140, 'var(--gain)', true], [25, -25, 90, 'var(--pb-gold)', false], [36, -7, 160, 'var(--tone)', true],
  [30, 15, -60, 'var(--gain)', false], [13, 25, 120, 'var(--pb-gold)', true], [-9, 26, -140, 'var(--tone)', false], [-27, 14, 100, 'var(--gain)', false],
];
/** Moves when the `is-on` class appears around it. `pop` = there is something to celebrate. The number itself must be in the text beside it. */
export function FlowBar({ value, pop, tone = '' }: { value: number; pop: boolean; tone?: string }) {
  const at = Math.min(100, Math.max(0, value));
  return (
    <div className={`pb-bar ${tone}`} aria-hidden style={{ '--to': at ? `max(5px, ${at}%)` : '0px' } as CSSProperties}>
      <span><i /></span>
      <div className="pb-tip"><em />{pop && <>{SPARKS.map(([x, y, turn, color, star], k) => <i key={k} className={star ? 'is-star' : ''} style={{ '--x': `${x}px`, '--y': `${y}px`, '--r': `${turn}deg`, background: color } as CSSProperties} />)}<b /></>}</div>
    </div>
  );
}
