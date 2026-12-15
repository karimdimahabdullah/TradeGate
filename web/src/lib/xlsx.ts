// Minimal .xlsx reader for the backtest import: no library. An .xlsx is a zip of XML parts; this unzips with the
// platform's DecompressionStream and reads one sheet into records keyed by the header row, like parseCsv.

const DATE_COLUMNS = ['opened_at', 'closed_at'];

/** Reads the "Trades" sheet (else the first sheet). Each record also carries `_row`, its row number in the sheet. */
export async function readXlsx(data: ArrayBuffer, ignoreForEmpty: readonly string[] = []): Promise<Record<string, string>[]> {
  const zip = await unzip(new Uint8Array(data));
  const part = (name: string) => zip.get(name) ?? null;
  const workbook = part('xl/workbook.xml');
  if (!workbook) throw new Error('not an Excel .xlsx file');
  const date1904 = /date1904="(1|true)"/.test(workbook);
  const sheets = [...workbook.matchAll(/<sheet\b[^>]*>/g)].map((m) => ({ name: decode(attr(m[0], 'name') ?? ''), rid: attr(m[0], 'r:id') ?? '' }));
  const sheet = sheets.find((s) => s.name.trim().toLowerCase() === 'trades') ?? sheets[0];
  if (!sheet) throw new Error('the file has no sheets');
  const rels = part('xl/_rels/workbook.xml.rels') ?? '';
  const target = [...rels.matchAll(/<Relationship\b[^>]*>/g)].map((m) => m[0]).find((r) => attr(r, 'Id') === sheet.rid);
  const path = target ? (attr(target, 'Target') ?? '').replace(/^\/?(xl\/)?/, 'xl/') : 'xl/worksheets/sheet1.xml';
  const xml = part(path);
  if (!xml) throw new Error(`sheet "${sheet.name}" not found in the file`);

  const shared = [...(part('xl/sharedStrings.xml') ?? '').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => texts(m[1]));
  const grid: { row: number; cells: Map<number, string> }[] = [];
  for (const r of xml.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const cells = new Map<number, string>();
    for (const c of (r[2] ?? '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const ref = attr(c[1], 'r') ?? '';
      const type = attr(c[1], 't');
      const body = c[2] ?? '';
      const v = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1];
      const value = type === 's' ? shared[Number(v)] ?? '' : type === 'inlineStr' ? texts(body) : v != null ? decode(v) : '';
      cells.set(colIndex(ref), value);
    }
    grid.push({ row: Number(attr(r[1], 'r')) || grid.length + 1, cells });
  }
  const [head, ...body] = grid.filter((g) => [...g.cells.values()].some((x) => x.trim() !== ''));
  if (!head) return [];
  const keys = new Map([...head.cells].map(([i, h]) => [i, h.trim().toLowerCase().replace(/\s+/g, '_')]));
  return body
    .map((g) => {
      const rec: Record<string, string> = { _row: String(g.row) };
      for (const [i, k] of keys) {
        let v = (g.cells.get(i) ?? '').trim();
        // Dates arrive as Excel serial numbers (days since 1899-12-30, or 1904-01-01); text dates pass through.
        if (DATE_COLUMNS.includes(k) && /^\d+(\.\d+)?$/.test(v)) v = serialToText(Number(v), date1904);
        rec[k] = v;
      }
      return rec;
    })
    .filter((rec) => Object.entries(rec).some(([k, v]) => k !== '_row' && !ignoreForEmpty.includes(k) && v !== ''));
}

/** Excel serial date → "YYYY-MM-DD HH:MM" as typed (wall-clock time, no time zone shift). */
export function serialToText(serial: number, date1904 = false): string {
  const minutes = Math.round((serial + (date1904 ? 1462 : 0) - 25569) * 1440); // 25569 = 1970-01-01 in the 1900 system
  return new Date(minutes * 60_000).toISOString().slice(0, 16).replace('T', ' ');
}

const attr = (tag: string, name: string) => new RegExp(`\\s${name.replace(':', '\\:')}="([^"]*)"`).exec(tag)?.[1] ?? null;
const texts = (xml: string) => decode([...xml.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((m) => m[1]).join(''));
const decode = (s: string) => s.replace(/&(lt|gt|quot|apos|amp|#\d+|#x[0-9a-f]+);/gi, (_, e: string) =>
  e[0] === '#' ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1)))
    : ({ lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' } as Record<string, string>)[e.toLowerCase()]);
const colIndex = (ref: string) => [...(/^[A-Z]+/.exec(ref)?.[0] ?? 'A')].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;

/** The text parts of a zip (xml/rels), by path. Stored and deflated entries; zip64 and encryption are not supported. */
async function unzip(b: Uint8Array): Promise<Map<string, string>> {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let eocd = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 65_557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('not an Excel .xlsx file (no zip directory)');
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const out = new Map<string, string>();
  const utf8 = new TextDecoder();
  for (let n = 0; n < count; n++) {
    if (dv.getUint32(p, true) !== 0x02014b50) throw new Error('damaged .xlsx file');
    const method = dv.getUint16(p + 10, true), size = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true), extraLen = dv.getUint16(p + 30, true), commentLen = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    const name = utf8.decode(b.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;
    if (!/\.(xml|rels)$/.test(name)) continue; // pictures etc. are not needed
    const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
    const raw = b.subarray(start, start + size);
    if (method === 0) out.set(name, utf8.decode(raw));
    else if (method === 8) out.set(name, utf8.decode(await new Response(new Blob([raw.slice()]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()));
    else throw new Error(`unsupported compression in ${name}`);
  }
  return out;
}
