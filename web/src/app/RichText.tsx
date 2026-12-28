import { Ban, Bold, Highlighter, Italic, List, ListOrdered } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type ClipboardEvent, type CSSProperties } from 'react';
import { LIST, MARKS, parseBlocks, parseInline, spansText, type Mark, type Span } from '../lib/richtext';
import './richtext.css';

const TOUCH = matchMedia('(pointer: coarse)').matches;
const COLOURS = Object.entries(MARKS) as [Mark, string][];
const markOf = (css: string) => COLOURS.find(([, c]) => c === css)?.[0];

/** Stored text → the box's content, one element per line, built as nodes (never innerHTML). */
function fill(root: HTMLElement, text: string) {
  const document = root.ownerDocument; // the overlay's pop-out window has its own
  root.replaceChildren();
  if (!text) return;
  let list: HTMLElement | null = null;
  let next = 0; // the number that continues the current numbered list
  for (const line of text.split('\n')) {
    const item = LIST.exec(line);
    const n = Number(item?.[1] ?? 0);
    const el = document.createElement(item ? 'li' : 'div');
    for (const s of parseInline(line.slice(item?.[0].length ?? 0))) {
      let node: Node = document.createTextNode(s.text);
      const wrap = (tag: string) => { const w = document.createElement(tag); w.append(node); node = w; return w; };
      if (s.italic) wrap('i');
      if (s.bold) wrap('b');
      if (s.mark) wrap('span').style.backgroundColor = MARKS[s.mark];
      el.append(node);
    }
    if (!el.textContent) el.replaceChildren(document.createElement('br'));
    if (!item) { list = null; root.append(el); continue; }
    if (list?.tagName !== (n ? 'OL' : 'UL') || (n && n !== next)) {
      root.append(list = document.createElement(n ? 'ol' : 'ul'));
      if (n > 1) list.setAttribute('start', String(n));
    }
    list.append(el);
    next = n + 1;
  }
}

/** The box's content → stored text (**bold**, *italic*, ==highlight==, "- " lists). */
function read(root: HTMLElement): string {
  const lines: { prefix: string; spans: Span[] }[] = [];
  let cur: Span[] | null = null;
  const walk = (node: Node, f: Omit<Span, 'text'>, prefix: () => string) => {
    const line = () => { if (!cur) lines.push({ prefix: prefix(), spans: (cur = []) }); return cur; };
    for (const n of node.childNodes) {
      if (n.nodeType === Node.TEXT_NODE) {
        n.textContent!.replace(/\u00a0/g, ' ').split('\n').forEach((text, i) => { if (i) cur = null; if (text) line().push({ ...f, text }); });
      } else if (n.nodeType === Node.ELEMENT_NODE) { // not instanceof: the pop-out window has its own HTMLElement
        const { tagName: tag, style: st } = n as HTMLElement;
        if (tag === 'BR') { line(); cur = null; continue; }
        const next = {
          bold: st.fontWeight ? st.fontWeight === 'bold' || Number(st.fontWeight) >= 600 : f.bold || tag === 'B' || tag === 'STRONG',
          italic: st.fontStyle ? st.fontStyle === 'italic' : f.italic || tag === 'I' || tag === 'EM',
          mark: st.backgroundColor ? markOf(st.backgroundColor) : f.mark,
        };
        let num = (n as HTMLOListElement).start || 1;
        const inner = tag === 'UL' ? () => '- ' : tag === 'OL' ? () => `${num++}. ` : prefix;
        if (['DIV', 'P', 'UL', 'OL', 'LI'].includes(tag)) { cur = null; walk(n, next, inner); cur = null; } else walk(n, next, inner);
      }
    }
  };
  walk(root, { bold: false, italic: false }, () => '');
  return lines.map((l) => l.prefix + spansText(l.spans)).join('\n');
}

/** A text box that shows its formatting. Selecting text opens a small bar: Bold, Italic, Highlight (colours), List (dots, numbers). */
export function RichText({ label, value, onChange, rows, placeholder }: { label: string; value: string; onChange: (v: string) => void; rows: number; placeholder: string }) {
  const box = useRef<HTMLDivElement>(null);
  const shown = useRef<string | null>(null); // the text the box holds now: only a change from elsewhere redraws it, so the cursor stays put
  const [bar, setBar] = useState<{ at: CSSProperties; bold: boolean; italic: boolean; mark?: Mark; list?: 'ul' | 'ol' } | null>(null);
  const [menu, setMenu] = useState<'mark' | 'list' | null>(null); // the options open under the bar
  useLayoutEffect(() => {
    const el = box.current!;
    if (value === shown.current) return;
    fill(el, value);
    shown.current = value;
    const sel = el.ownerDocument.getSelection();
    if (el.ownerDocument.activeElement === el) { sel?.selectAllChildren(el); sel?.collapseToEnd(); }
  }, [value]);
  const changed = () => { shown.current = read(box.current!); onChange(shown.current); };

  // The box may sit in the overlay's pop-out window: always ask its own document and window.
  const doc = () => box.current?.ownerDocument ?? document;
  const place = () => {
    const d = doc(), w = d.defaultView ?? window, s = d.getSelection(), el = box.current;
    if (!el || !s || s.isCollapsed || !s.rangeCount || !el.contains(s.anchorNode) || !el.contains(s.focusNode) || !el.parentElement!.contains(d.activeElement)) { setBar(null); setMenu(null); return; }
    const r = s.getRangeAt(0).getBoundingClientRect();
    const above = r.top > 110;
    // Phones: across the bottom edge, just above the keyboard. Next to the words it would sit under Android's own
    // cut/copy menu and drag handles (seen on the owner's phone). At the top when the words themselves are down there.
    const at: CSSProperties = TOUCH ? { left: 0, right: 0, ...(r.bottom > w.innerHeight - 110 ? { top: 0 } : { bottom: 0 }) }
      // Above: held at its bottom edge, so opening the options grows it upwards, away from the text.
      : { left: Math.max(8, Math.min(r.left + r.width / 2 - 151, w.innerWidth - 310)), ...(above ? { bottom: w.innerHeight - r.top + 8 } : { top: Math.min(r.bottom + 8, w.innerHeight - 110) }) };
    setBar({
      at,
      bold: d.queryCommandState('bold'), italic: d.queryCommandState('italic'), mark: markOf(String(d.queryCommandValue('backColor'))),
      list: d.queryCommandState('insertOrderedList') ? 'ol' : d.queryCommandState('insertUnorderedList') ? 'ul' : undefined,
    });
  };
  useEffect(() => {
    const d = doc(), w = d.defaultView ?? window;
    d.addEventListener('selectionchange', place);
    w.addEventListener('scroll', place, true);
    w.addEventListener('resize', place);
    return () => { d.removeEventListener('selectionchange', place); w.removeEventListener('scroll', place, true); w.removeEventListener('resize', place); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // execCommand is old but every browser has it, and it keeps Ctrl+Z working.
  const run = (cmd: string, arg?: string) => { box.current!.focus(); doc().execCommand(cmd, false, arg); place(); };
  const paste = (e: ClipboardEvent) => {
    e.preventDefault(); // plain text only; a pasted screenshot goes on to the image block around this box
    const text = e.clipboardData.getData('text/plain').replace(/\r\n?/g, '\n');
    if (text) doc().execCommand('insertText', false, text);
  };
  const tool = (name: string, Icon: typeof Bold, on: boolean, act: () => void, opens?: 'mark' | 'list') => (
    <button type="button" aria-pressed={opens ? undefined : on} aria-expanded={opens && menu === opens} className={on ? 'on' : undefined} onClick={act}><Icon className="icon" aria-hidden />{name}</button>
  );
  const list = (kind: 'ul' | 'ol') => { run(kind === 'ul' ? 'insertUnorderedList' : 'insertOrderedList'); setMenu(null); }; // the same kind again removes it
  const colour = (css: string) => { run('hiliteColor', css); setMenu(null); };
  return (
    <div className="rich-wrap" onBlur={() => setTimeout(place) /* after the focus has moved */}>
      <div ref={box} className={`rich-edit${value ? '' : ' is-empty'}`} contentEditable suppressContentEditableWarning role="textbox" aria-multiline aria-label={label}
        data-placeholder={placeholder} style={{ minHeight: `${rows * 1.65 + 1.4}em` }} onInput={changed} onPaste={paste} onDrop={(e) => e.preventDefault()} />
      {bar && (
        <div className="rich-pop" role="toolbar" aria-label="Format the selected text" style={bar.at} onMouseDown={(e) => e.preventDefault() /* keep the selection */}>
          <div>
            {tool('Bold', Bold, bar.bold, () => run('bold'))}
            {tool('Italic', Italic, bar.italic, () => run('italic'))}
            {tool('Highlight', Highlighter, !!bar.mark, () => setMenu(menu === 'mark' ? null : 'mark'), 'mark')}
            {tool('List', List, !!bar.list, () => setMenu(menu === 'list' ? null : 'list'), 'list')}
          </div>
          {menu === 'mark' && (
            <div role="group" aria-label="Highlight colour">
              {COLOURS.map(([name, css]) => (
                <button key={name} type="button" className="swatch" aria-label={name} title={name} aria-pressed={bar.mark === name} onClick={() => colour(css)}><span className={`m-${name}`} /></button>
              ))}
              <button type="button" disabled={!bar.mark} onClick={() => colour('transparent')}><Ban className="icon" aria-hidden />Remove</button>
            </div>
          )}
          {menu === 'list' && (
            <div role="group" aria-label="List type">
              {tool('Dots', List, bar.list === 'ul', () => list('ul'))}
              {tool('Numbers', ListOrdered, bar.list === 'ol', () => list('ol'))}
              <button type="button" disabled={!bar.list} onClick={() => list(bar.list!)}><Ban className="icon" aria-hidden />No list</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function Spans({ spans }: { spans: Span[] }) {
  return <>{spans.map((s, i) => {
    const t = s.italic ? <em>{s.text}</em> : s.text;
    const b = s.bold ? <strong>{t}</strong> : t;
    return s.mark ? <mark key={i} className={`m-${s.mark}`}>{b}</mark> : <span key={i}>{b}</span>;
  })}</>;
}

/** Renders stored text as React elements (never innerHTML). */
export function Formatted({ text }: { text: string }) {
  return (
    <div className="rich-out">
      {parseBlocks(text).map((b, i) => b.type === 'ul'
        ? <ul key={i}>{b.items.map((it, j) => <li key={j}><Spans spans={it} /></li>)}</ul>
        : b.type === 'ol' ? <ol key={i} start={b.start}>{b.items.map((it, j) => <li key={j}><Spans spans={it} /></li>)}</ol>
        : <p key={i}>{b.lines.map((l, j) => <span key={j}>{j > 0 && <br />}<Spans spans={l} /></span>)}</p>)}
    </div>
  );
}
