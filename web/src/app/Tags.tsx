import { useTags } from '../lib/settings';
import type { Trade } from '../lib/trade';
import { MOODS } from '../shared/settings';

export type TagPatch = Pick<Trade, 'setup' | 'mood' | 'mistakes'>;

/** Setup, mood and mistake chips. `onChange` gets a function so quick taps always build on the latest saved trade. */
export function TagPicker({ value, onChange, mistakes = false }: { value: TagPatch; onChange: (f: (t: TagPatch) => TagPatch) => void; mistakes?: boolean }) {
  const tags = useTags();
  const has = value.mistakes ?? [];
  return (
    <div className="tags">
      <Chips label="Setup" options={tags.setups} on={value.setup ? [value.setup] : []} onPick={(x) => onChange((t) => ({ setup: t.setup === x ? null : x }))} />
      <Chips label="Mood before entry" options={MOODS} on={value.mood ? [value.mood] : []} onPick={(x) => onChange((t) => ({ mood: t.mood === x ? null : x }))} />
      {mistakes && <Chips label="Mistakes (any)" options={tags.mistakes} on={has}
        onPick={(x) => onChange((t) => ({ mistakes: t.mistakes?.includes(x) ? t.mistakes.filter((m) => m !== x) : [...(t.mistakes ?? []), x] }))} />}
    </div>
  );
}

function Chips({ label, options, on, onPick }: { label: string; options: string[]; on: string[]; onPick: (x: string) => void }) {
  return (
    <div className="field" role="group" aria-label={label}>
      <span>{label}</span>
      <div className="tag-row">
        {/* a tag removed from Settings still shows on the trades that have it */}
        {[...options, ...on.filter((x) => !options.includes(x))].map((x) => (
          <button key={x} type="button" className="tag" aria-pressed={on.includes(x)}
            onClick={(e) => { if (e.detail) e.currentTarget.blur(); onPick(x); }}>{x}</button> // after a tap, Enter goes on to the next step
        ))}
      </div>
    </div>
  );
}
