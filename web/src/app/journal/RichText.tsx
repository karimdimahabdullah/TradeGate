import { Bold, Highlighter, Italic, List } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type ClipboardEvent } from 'react';
import { parseInline, spansText, type Span } from '../../lib/richtext';

const TOUCH = matchMedia('(pointer: coarse)').matches;
const MARK = 'rgb(254, 240, 138)'; // written into the box by the browser's own highlight command; journal.css sets the colour you see

/** Stored text → the box's content, one element per line, built as nodes (never innerHTML). */
function fill(root: HTMLElement, text: string) {
  root.replaceChildren();
  if (!text) return;
  let ul: HTMLElement | null = null;
  for (const line of text.split('\n')) {
    const item = line.startsWith('- ');
    const el = document.createElement(item ? 'li' : 'div');
    for (const s of parseInline(item ? line.slice(2) : line)) {
      let node: Node = document.createTextNode(s.text);
      const wrap = (tag: string) => { const w = document.createElement(tag); w.append(node); node = w; return w; };
      if (s.italic) wrap('i');
      if (s.bold) wrap('b');
      if (s.mark) wrap('span').style.backgroundColor = MARK;
      el.append(node);
    }
    if (!el.textContent) el.replaceChildren(document.createElement('br'));
    if (item) { if (!ul) root.append(ul = document.createElement('ul')); ul.append(el); } else { ul = null; root.append(el); }
  }
}

/** The box's content → stored text (**bold**, *italic*, ==highlight==, "- " lists). */
function read(root: HTMLElement): string {
  const lines: { item: boolean; spans: Span[] }[] = [];
  let cur: Span[] | null = null;
  const walk = (node: Node, f: Omit<Span, 'text'>, item: boolean) => {
    const line = () => { if (!cur) lines.push({ item, spans: (cur = []) }); return cur; };
    for (const n of node.childNodes) {
      if (n.nodeType === Node.TEXT_NODE) {
        n.textContent!.replace(/\u00a0/g, ' ').split('\n').forEach((text, i) => { if (i) cur = null; if (text) line().push({ ...f, text }); });
      } else if (n instanceof HTMLElement) {
        const tag = n.tagName, st = n.style;
        if (tag === 'BR') { line(); cur = null; continue; }
        const next = {
          bold: st.fontWeight ? st.fontWeight === 'bold' || Number(st.fontWeight) >= 600 : f.bold || tag === 'B' || tag === 'STRONG',
          italic: st.fontStyle ? st.fontStyle === 'italic' : f.italic || tag === 'I' || tag === 'EM',
          mark: st.backgroundColor ? st.backgroundColor === MARK : f.mark,
        };
        if (['DIV', 'P', 'UL', 'OL', 'LI'].includes(tag)) { cur = null; walk(n, next, item || tag === 'LI'); cur = null; } else walk(n, next, item);
      }
    }
  };
  walk(root, { bold: false, italic: false }, false);
  return lines.map((l) => (l.item ? '- ' : '') + spansText(l.spans)).join('\n');
}

/** A text box that shows its formatting. Selecting text opens a small bar: Bold, Italic, Highlight, List. */
export function RichText({ label, value, onChange, rows, placeholder }: { label: string; value: string; onChange: (v: string) => void; rows: number; placeholder: string }) {
  const box = useRef<HTMLDivElement>(null);
  const shown = useRef<string | null>(null); // the text the box holds now: only a change from elsewhere redraws it, so the cursor stays put
  const [bar, setBar] = useState<{ x: number; y: number; on: boolean[] } | null>(null);
  useLayoutEffect(() => {
    const el = box.current!;
    if (value === shown.current) return;
    fill(el, value);
    shown.current = value;
    if (document.activeElement === el) { getSelection()?.selectAllChildren(el); getSelection()?.collapseToEnd(); }
  }, [value]);
  const changed = () => { shown.current = read(box.current!); onChange(shown.current); };

  const marked = () => document.queryCommandValue('backColor') === MARK;
  const place = () => {
    const s = getSelection(), el = box.current;
    if (!el || !s || s.isCollapsed || !s.rangeCount || !el.contains(s.anchorNode) || !el.contains(s.focusNode) || !el.parentElement!.contains(document.activeElement)) return setBar(null);
    const r = s.getRangeAt(0).getBoundingClientRect();
    const above = !TOUCH && r.top > 60; // phones show their own copy/paste menu above the selection
    setBar({
      x: Math.max(8, Math.min(r.left + r.width / 2 - 151, innerWidth - 310)), y: above ? r.top - 48 : Math.min(r.bottom + (TOUCH ? 28 : 8), innerHeight - 56),
      on: [document.queryCommandState('bold'), document.queryCommandState('italic'), marked(), document.queryCommandState('insertUnorderedList')],
    });
  };
  useEffect(() => {
    document.addEventListener('selectionchange', place);
    addEventListener('scroll', place, true);
    addEventListener('resize', place);
    return () => { document.removeEventListener('selectionchange', place); removeEventListener('scroll', place, true); removeEventListener('resize', place); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // execCommand is old but every browser has it, and it keeps Ctrl+Z working.
  const run = (cmd: string, arg?: string) => { box.current!.focus(); document.execCommand(cmd, false, arg); place(); };
  const paste = (e: ClipboardEvent) => {
    e.preventDefault(); // plain text only; a pasted screenshot goes on to the image block around this box
    const text = e.clipboardData.getData('text/plain').replace(/\r\n?/g, '\n');
    if (text) document.execCommand('insertText', false, text);
  };
  const tools = [
    { name: 'Bold', Icon: Bold, act: () => run('bold') },
    { name: 'Italic', Icon: Italic, act: () => run('italic') },
    { name: 'Highlight', Icon: Highlighter, act: () => run('hiliteColor', marked() ? 'transparent' : MARK) },
    { name: 'List', Icon: List, act: () => run('insertUnorderedList') },
  ];
  return (
    <div className="rich-wrap" onBlur={() => requestAnimationFrame(place)}>
      <div ref={box} className={`rich-edit${value ? '' : ' is-empty'}`} contentEditable suppressContentEditableWarning role="textbox" aria-multiline aria-label={label}
        data-placeholder={placeholder} style={{ minHeight: `${rows * 1.65 + 1.4}em` }} onInput={changed} onPaste={paste} onDrop={(e) => e.preventDefault()} />
      {bar && (
        <div className="rich-pop" role="toolbar" aria-label="Format the selected text" style={{ left: bar.x, top: bar.y }}>
          {tools.map(({ name, Icon, act }, i) => (
            <button key={name} type="button" aria-pressed={bar.on[i]} onMouseDown={(e) => e.preventDefault() /* keep the selection */} onClick={act}><Icon className="icon" aria-hidden />{name}</button>
          ))}
        </div>
      )}
    </div>
  );
}
