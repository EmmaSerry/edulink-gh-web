/**
 * Enrolment extract: for every circuit, one page (Excel sheet) of Public schools and one of Private schools. Each school
 * shows class-by-class enrolment (boys and girls added together) with KG / Primary / JHS totals; each group has its own totals only
 * (public and private are never added together). Times New Roman, 14pt or larger. Real Excel and Word files, no library.
 */
import { Sheet, downloadBook } from "./xlsxBook";
import { CLASS_ROWS, PRIMARY_KEYS, JHS_KEYS, titleCase, type CensusRow } from "./censusModel";

export interface ExtractLine {
  name: string;
  cls: Record<string, [number, number]>; // class key -> [boys, girls]
  kg: [number, number];
  pri: [number, number];
  jhs: [number, number];
  all: [number, number];
}
export interface ExtractGroup {
  label: string; // "Public schools" | "Private schools"
  lines: ExtractLine[];
  total: ExtractLine;
}
export interface ExtractCircuit {
  name: string;
  groups: ExtractGroup[];
  total: ExtractLine;
}
export interface ExtractOptions {
  nursery: boolean;
  district: string;
  circuits: string[]; // empty = all
  types: ("PUBLIC" | "PRIVATE")[];
}

const add = (a: [number, number], b: [number, number]): [number, number] => [a[0] + b[0], a[1] + b[1]];
const sum = (r: ExtractLine[], name: string): ExtractLine => {
  const t: ExtractLine = { name, cls: {}, kg: [0, 0], pri: [0, 0], jhs: [0, 0], all: [0, 0] };
  for (const c of CLASS_ROWS) t.cls[c.key] = [0, 0];
  for (const l of r) {
    for (const c of CLASS_ROWS) t.cls[c.key] = add(t.cls[c.key], l.cls[c.key]);
    t.kg = add(t.kg, l.kg);
    t.pri = add(t.pri, l.pri);
    t.jhs = add(t.jhs, l.jhs);
    t.all = add(t.all, l.all);
  }
  return t;
};

function lineOf(r: CensusRow): ExtractLine {
  const v = (k: string) => r.n[k] ?? 0;
  const cls: Record<string, [number, number]> = {};
  for (const c of CLASS_ROWS) cls[c.key] = [v(`${c.key}_b`), v(`${c.key}_g`)];
  const two = (keys: string[]): [number, number] => keys.reduce<[number, number]>((s, k) => add(s, cls[k]), [0, 0]);
  const kg = two(["kg1", "kg2"]);
  const pri = two(PRIMARY_KEYS);
  const jhs = two(JHS_KEYS);
  return { name: r.name, cls, kg, pri, jhs, all: add(add(kg, pri), jhs) };
}

export function buildExtract(rows: CensusRow[], o: ExtractOptions): ExtractCircuit[] {
  const names = Array.from(new Set(rows.map((r) => r.circuit || "No circuit stated"))).sort();
  const out: ExtractCircuit[] = [];
  for (const name of names) {
    if (o.circuits.length && !o.circuits.includes(name)) continue;
    const here = rows.filter((r) => (r.circuit || "No circuit stated") === name);
    const groups: ExtractGroup[] = [];
    for (const t of ["PUBLIC", "PRIVATE"] as const) {
      if (!o.types.includes(t)) continue;
      const lines = here
        .filter((r) => (r.school_type ?? "").toUpperCase() === t)
        .map(lineOf)
        .sort((a, b) => a.name.localeCompare(b.name));
      if (lines.length === 0) continue;
      groups.push({ label: t === "PUBLIC" ? "Public schools" : "Private schools", lines, total: sum(lines, `Total ${t === "PUBLIC" ? "public" : "private"} (${lines.length} school${lines.length === 1 ? "" : "s"})`) });
    }
    if (groups.length === 0) continue;
    out.push({ name: titleCase(name), groups, total: sum(groups.flatMap((g) => g.lines), "Circuit total") });
  }
  return out;
}

const T = (p: [number, number]) => p[0] + p[1];
const safeName = (s: string) => s.replace(/[\\/?*[\]:]/g, " ").slice(0, 31);

/* ------------------------------ shared layout ------------------------------ */
/** Column heads, in order, after S/N and School. kind "tot" columns are the grey level totals. */
interface Col {
  label: string;
  tot: boolean;
  val: (l: ExtractLine, o: ExtractOptions) => number;
}
const cls = (key: string) => (l: ExtractLine) => T(l.cls[key] ?? [0, 0]);
function columns(o: ExtractOptions): Col[] {
  const out: Col[] = [];
  if (o.nursery) out.push({ label: "NUR", tot: false, val: cls("nur") });
  out.push({ label: "KG1", tot: false, val: cls("kg1") }, { label: "KG2", tot: false, val: cls("kg2") }, { label: "KG TOT", tot: true, val: (l) => T(l.kg) });
  for (const k of PRIMARY_KEYS) out.push({ label: `B${k.slice(1)}`, tot: false, val: cls(k) });
  out.push({ label: "PRY TOT", tot: true, val: (l) => T(l.pri) });
  for (const k of JHS_KEYS) out.push({ label: `JHS${k.slice(1)}`, tot: false, val: cls(k) });
  out.push({ label: "JHS TOT", tot: true, val: (l) => T(l.jhs) });
  out.push({ label: "TOTAL", tot: true, val: (l, o2) => T(l.all) + (o2.nursery ? T(l.cls.nur ?? [0, 0]) : 0) });
  return out;
}
const COLORS = { head: "1F4E79", title: "BDD7EE", group: "DDEBF7", tot: "F2F2F2", total: "FFF2CC" };

/* ------------------------------ Excel ------------------------------ */
export function downloadExtractXlsx(filename: string, data: ExtractCircuit[], o: ExtractOptions): void {
  const F = "Times New Roman";
  const cols = columns(o);
  const nCols = 2 + cols.length;
  const bd = "#000000";
  const sheets: Sheet[] = [];
  const used = new Set<string>();
  const hex = (h: string) => "#" + h;

  for (const c of data) {
    for (const g of c.groups) {
      const pub = g.label.startsWith("Public");
      let nm = safeName(`${c.name} ${pub ? "Public" : "Private"}`);
      for (let i = 2; used.has(nm); i++) nm = safeName(`${c.name} ${pub ? "Public" : "Private"} ${i}`);
      used.add(nm);
      const sh = new Sheet(nm);
      sh.widths = [7, 44, ...cols.map((k) => (k.tot ? 12 : 9))];
      sh.merge(1, 1, 1, nCols, { v: `${c.name.toUpperCase()} CIRCUIT`, s: { font: F, sz: 18, b: true, fill: hex(COLORS.title), color: "#000000", v: "center", border: bd } });
      sh.heights.set(1, 30);
      sh.merge(2, 1, 2, nCols, { v: `${g.label.toUpperCase()}  (${g.lines.length})`, s: { font: F, sz: 16, b: true, fill: hex(COLORS.group), color: "#000000", v: "center", border: bd } });
      sh.heights.set(2, 28);
      const hs = { font: F, sz: 14, b: true, fill: hex(COLORS.head), color: "#FFFFFF", h: "center" as const, v: "center" as const, border: bd, wrap: true };
      sh.set(3, 1, { v: "S/N", s: hs });
      sh.set(3, 2, { v: "SCHOOL", s: hs });
      cols.forEach((k, i) => sh.set(3, 3 + i, { v: k.label, s: hs }));
      sh.heights.set(3, 28);
      sh.freeze = [3, 2];
      let row = 4;
      g.lines.forEach((l, idx) => {
        sh.set(row, 1, { v: idx + 1, s: { font: F, sz: 14, h: "center", v: "center", border: bd } });
        sh.set(row, 2, { v: l.name.toUpperCase(), s: { font: F, sz: 14, v: "center", border: bd, wrap: true } });
        cols.forEach((k, i) => sh.set(row, 3 + i, { v: k.val(l, o), s: { font: F, sz: 14, b: k.tot, h: "center", v: "center", border: bd, fmt: "#,##0", fill: k.tot ? hex(COLORS.tot) : undefined } }));
        sh.heights.set(row, 24);
        row++;
      });
      const tf = { font: F, sz: 14, b: true, fill: hex(COLORS.total), v: "center" as const, border: bd };
      sh.merge(row, 1, row, 2, { v: `TOTAL ${pub ? "PUBLIC" : "PRIVATE"}`, s: tf });
      cols.forEach((k, i) => sh.set(row, 3 + i, { v: k.val(g.total, o), s: { ...tf, h: "center", fmt: "#,##0" } }));
      sh.heights.set(row, 26);
      sheets.push(sh);
    }
  }
  downloadBook(filename, sheets);
}

/* ------------------------------ Word ------------------------------ */
const enc = new TextEncoder();
const CRC = (() => {
  const t: number[] = [];
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t.push(c >>> 0);
  }
  return t;
})();
const crc32 = (b: Uint8Array) => {
  let c = 0xffffffff;
  for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
function zipStore(files: { name: string; data: Uint8Array }[]): Uint8Array {
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name);
    const crc = crc32(f.data);
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true);
    lh.setUint16(4, 20, true);
    lh.setUint16(6, 0x0800, true);
    lh.setUint16(12, 0x21, true);
    lh.setUint32(14, crc, true);
    lh.setUint32(18, f.data.length, true);
    lh.setUint32(22, f.data.length, true);
    lh.setUint16(26, name.length, true);
    parts.push(new Uint8Array(lh.buffer), name, f.data);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true);
    ch.setUint16(4, 20, true);
    ch.setUint16(6, 20, true);
    ch.setUint16(8, 0x0800, true);
    ch.setUint16(14, 0x21, true);
    ch.setUint32(16, crc, true);
    ch.setUint32(20, f.data.length, true);
    ch.setUint32(24, f.data.length, true);
    ch.setUint16(28, name.length, true);
    ch.setUint32(42, offset, true);
    central.push(new Uint8Array(ch.buffer), name);
    offset += 30 + name.length + f.data.length;
  }
  const cd = central.reduce((s, p) => s + p.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, cd, true);
  end.setUint32(16, offset, true);
  const all = [...parts, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((s, p) => s + p.length, 0));
  let o = 0;
  for (const p of all) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}
const xe = (s: string) => s.replace(/[<>&"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" })[c] as string).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");
const n0 = (v: number) => v.toLocaleString("en-GB");

const FONT = `<w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:cs="Times New Roman" w:eastAsia="Times New Roman"/>`;
function run(text: string, o: { sz?: number; b?: boolean; i?: boolean; color?: string } = {}): string {
  return `<w:r><w:rPr>${FONT}${o.b ? "<w:b/>" : ""}${o.i ? "<w:i/>" : ""}${o.color ? `<w:color w:val="${o.color}"/>` : ""}<w:sz w:val="${o.sz ?? 28}"/></w:rPr><w:t xml:space="preserve">${xe(text)}</w:t></w:r>`;
}
function para(text: string, o: { sz?: number; b?: boolean; i?: boolean; color?: string; before?: boolean; after?: number } = {}): string {
  return `<w:p><w:pPr>${o.before ? "<w:pageBreakBefore/>" : ""}<w:spacing w:before="0" w:after="${o.after ?? 80}"/></w:pPr>${run(text, o)}</w:p>`;
}
/** A table cell. lines = one paragraph each (all 14pt+). vm: vertical merge ("start" | "cont"). */
function tc(lines: string[], w: number, o: { fill?: string; b?: boolean; color?: string; left?: boolean; span?: number; vm?: "start" | "cont" } = {}): string {
  const ps = (lines.length ? lines : [""]).map(
    (t) => `<w:p><w:pPr><w:spacing w:before="0" w:after="0"/><w:jc w:val="${o.left ? "left" : "center"}"/></w:pPr>${t ? run(t, { sz: 28, b: o.b, color: o.color }) : ""}</w:p>`
  );
  return (
    `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/>${o.span ? `<w:gridSpan w:val="${o.span}"/>` : ""}${o.vm === "start" ? '<w:vMerge w:val="restart"/>' : o.vm === "cont" ? "<w:vMerge/>" : ""}` +
    `${o.fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${o.fill}"/>` : ""}<w:vAlign w:val="center"/></w:tcPr>${ps.join("")}</w:tc>`
  );
}

export function downloadExtractDocx(filename: string, data: ExtractCircuit[], o: ExtractOptions): void {
  const cols = columns(o);
  const wSn = 500;
  const wSchool = 2900;
  const wTot = 1050;
  const PAGE_W = 16838 - 2 * 400; // A4 landscape, 0.7 cm side margins: the table fills the page width
  const nPlain = cols.filter((k) => !k.tot).length;
  const wPlain = Math.floor((PAGE_W - wSn - wSchool - (cols.length - nPlain) * wTot) / nPlain);
  const widths = [wSn, wSchool, ...cols.map((k) => (k.tot ? wTot : wPlain))];
  const tableW = widths.reduce((a, b) => a + b, 0);
  const grid = `<w:tblGrid>${widths.map((w) => `<w:gridCol w:w="${w}"/>`).join("")}</w:tblGrid>`;
  const borders = `<w:tblBorders>${["top", "left", "bottom", "right", "insideH", "insideV"].map((b) => `<w:${b} w:val="single" w:sz="6" w:space="0" w:color="000000"/>`).join("")}</w:tblBorders>`;
  const mar = `<w:tblCellMar><w:left w:w="25" w:type="dxa"/><w:right w:w="25" w:type="dxa"/></w:tblCellMar>`;
  const body: string[] = [];

  data.forEach((c) => {
    c.groups.forEach((g) => {
      const pub = g.label.startsWith("Public");
      const band = (text: string, fill: string, sz: number) =>
        `<w:tr><w:trPr><w:cantSplit/><w:tblHeader/><w:trHeight w:val="470" w:hRule="atLeast"/></w:trPr>` +
        `<w:tc><w:tcPr><w:tcW w:w="${tableW}" w:type="dxa"/><w:gridSpan w:val="${widths.length}"/><w:shd w:val="clear" w:color="auto" w:fill="${fill}"/><w:vAlign w:val="center"/></w:tcPr>` +
        `<w:p><w:pPr><w:spacing w:before="0" w:after="0"/></w:pPr>${run(text, { sz, b: true })}</w:p></w:tc></w:tr>`;
      const hdr =
        `<w:tr><w:trPr><w:cantSplit/><w:tblHeader/><w:trHeight w:val="470" w:hRule="atLeast"/></w:trPr>` +
        tc(["S/N"], wSn, { fill: COLORS.head, b: true, color: "FFFFFF" }) +
        tc(["SCHOOL"], wSchool, { fill: COLORS.head, b: true, color: "FFFFFF" }) +
        cols.map((k, i) => tc([k.label], widths[2 + i], { fill: COLORS.head, b: true, color: "FFFFFF" })).join("") +
        `</w:tr>`;
      const rowOf = (sn: string, name: string, l: ExtractLine, kind: "school" | "total") =>
        `<w:tr><w:trPr><w:cantSplit/><w:trHeight w:val="450" w:hRule="atLeast"/></w:trPr>` +
        tc([sn], wSn, { fill: kind === "total" ? COLORS.total : undefined, b: kind === "total" }) +
        tc([name], wSchool, { left: true, fill: kind === "total" ? COLORS.total : undefined, b: kind === "total" }) +
        cols.map((k, i) => tc([n0(k.val(l, o))], widths[2 + i], { b: k.tot || kind === "total", fill: kind === "total" ? COLORS.total : k.tot ? COLORS.tot : undefined })).join("") +
        `</w:tr>`;
      body.push(para("", { before: true, after: 0, sz: 4 }));
      body.push(
        `<w:tbl><w:tblPr><w:tblW w:w="${tableW}" w:type="dxa"/>${borders}<w:tblLayout w:type="fixed"/>${mar}</w:tblPr>${grid}` +
          band(`${c.name.toUpperCase()} CIRCUIT`, COLORS.title, 36) +
          band(`${g.label.toUpperCase()}  (${g.lines.length})`, COLORS.group, 32) +
          hdr +
          g.lines.map((l, i) => rowOf(String(i + 1), l.name.toUpperCase(), l, "school")).join("") +
          rowOf("", `TOTAL ${pub ? "PUBLIC" : "PRIVATE"}`, g.total, "total") +
          `</w:tbl>`
      );
    });
  });
  if (body.length === 0) body.push(para("Nothing to show.", {}));

  const doc =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>` +
    body.join("") +
    `<w:p/><w:sectPr><w:pgSz w:w="16838" w:h="11906" w:orient="landscape"/><w:pgMar w:top="500" w:right="400" w:bottom="500" w:left="400" w:header="300" w:footer="300" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  const files = [
    { name: "[Content_Types].xml", x: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>` },
    { name: "_rels/.rels", x: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>` },
    { name: "word/document.xml", x: doc },
  ].map((f) => ({ name: f.name, data: enc.encode(f.x) }));
  const blob = new Blob([zipStore(files) as BlobPart], { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename.endsWith(".docx") ? filename : filename + ".docx";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
