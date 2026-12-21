// Reads the first sheet of an .xlsx file as rows of text. Only what a recipient list needs: shared strings,
// inline strings and plain values; no dates, formulas or styles. No dependencies (browser and Node 18+).

type Entry = { method: number; size: number; offset: number };

function entries(buf: DataView): Map<string, Entry> {
  let end = buf.byteLength - 22;
  while (end >= 0 && buf.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error("This is not an .xlsx file.");
  const out = new Map<string, Entry>();
  let p = buf.getUint32(end + 16, true);
  for (let n = buf.getUint16(end + 10, true); n > 0; n--) {
    if (buf.getUint32(p, true) !== 0x02014b50) throw new Error("The .xlsx file is damaged.");
    const nameLen = buf.getUint16(p + 28, true);
    const name = new TextDecoder().decode(new Uint8Array(buf.buffer, buf.byteOffset + p + 46, nameLen));
    out.set(name, { method: buf.getUint16(p + 10, true), size: buf.getUint32(p + 20, true), offset: buf.getUint32(p + 42, true) });
    p += 46 + nameLen + buf.getUint16(p + 30, true) + buf.getUint16(p + 32, true);
  }
  return out;
}

async function readText(buf: DataView, e: Entry): Promise<string> {
  const start = e.offset + 30 + buf.getUint16(e.offset + 26, true) + buf.getUint16(e.offset + 28, true);
  const data = new Uint8Array(buf.buffer as ArrayBuffer, buf.byteOffset + start, e.size);
  if (e.method === 0) return new TextDecoder().decode(data);
  if (e.method !== 8) throw new Error("The .xlsx file uses a compression this page cannot read.");
  return new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).text();
}

const unescape = (s: string) =>
  s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(lt|gt|quot|apos|amp));/gi, (_m, hex, dec, name) =>
    hex ? String.fromCodePoint(parseInt(hex, 16)) : dec ? String.fromCodePoint(Number(dec)) : { lt: "<", gt: ">", quot: '"', apos: "'", amp: "&" }[String(name).toLowerCase()]!);

/** All <t> texts inside a string item (rich text has several), without phonetic hints. */
const itemText = (xml: string) =>
  [...xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, "").matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => unescape(m[1])).join("");

function columnIndex(ref: string): number {
  let n = 0;
  for (const c of ref) {
    if (c < "A" || c > "Z") break;
    n = n * 26 + c.charCodeAt(0) - 64;
  }
  return n - 1;
}

export async function readXlsx(file: ArrayBuffer): Promise<string[][]> {
  const buf = new DataView(file);
  const files = entries(buf);
  const sheet = [...files.keys()].filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n)).sort((a, b) => Number(/\d+/.exec(a)![0]) - Number(/\d+/.exec(b)![0]))[0];
  if (!sheet) throw new Error("There is no sheet in this .xlsx file.");
  const stringsEntry = files.get("xl/sharedStrings.xml");
  const strings = stringsEntry ? [...(await readText(buf, stringsEntry)).matchAll(/<si(?:\s[^>]*)?>([\s\S]*?)<\/si>/g)].map((m) => itemText(m[1])) : [];
  const xml = await readText(buf, files.get(sheet)!);
  const rows: string[][] = [];
  for (const r of xml.matchAll(/<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const cells: string[] = [];
    for (const c of (r[1] ?? "").matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const ref = /\br="([A-Z]+)\d+"/.exec(c[1])?.[1];
      const type = /\bt="(\w+)"/.exec(c[1])?.[1];
      const value = /<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/.exec(c[2] ?? "")?.[1] ?? "";
      const text = type === "s" ? strings[Number(value)] ?? "" : type === "inlineStr" ? itemText(c[2] ?? "") : unescape(value);
      cells[ref ? columnIndex(ref) : cells.length] = text.trim();
    }
    const row = Array.from(cells, (x) => x ?? "");
    if (row.some(Boolean)) rows.push(row);
  }
  return rows;
}
