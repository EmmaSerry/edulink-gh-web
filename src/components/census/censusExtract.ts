/**
 * Enrolment extract: for every circuit, one page (Excel sheet) of Public schools and one of Private schools. Each school
 * shows class-by-class boys and girls together plus its KG / Primary / JHS sums; each group has its own totals only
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

const classCols = (nursery: boolean) => CLASS_ROWS.filter((c) => nursery || c.key !== "nur");
const T = (p: [number, number]) => p[0] + p[1];
const safeName = (s: string) => s.replace(/[\\/?*[\]:]/g, " ").slice(0, 31);

/* ------------------------------ Excel ------------------------------ */
export function downloadExtractXlsx(filename: string, data: ExtractCircuit[], o: ExtractOptions): void {
  const F = "Times New Roman";
  const NAVY = "#0A1F44";
  const head = { font: F, sz: 14, b: true, color: "#FFFFFF", fill: NAVY, h: "center" as const, v: "center" as const, wrap: true, border: "#6F7F99" };
  const headGreen = { ...head, fill: "#1B5E20" };
  const lab = { font: F, sz: 14, border: "#9AA7BD", h: "center" as const, v: "center" as const, color: "#333333" };
  const num = { font: F, sz: 14, border: "#9AA7BD", fmt: "#,##0", h: "center" as const, v: "center" as const };
  const numSum = { ...num, fill: "#EEF6EE" };
  const name = { font: F, sz: 14, border: "#9AA7BD", v: "center" as const, wrap: true };
  const tot = { ...num, b: true, fill: "#E3EBF7" };
  const totName = { ...name, b: true, fill: "#E3EBF7" };
  const totLab = { ...lab, b: true, fill: "#E3EBF7" };
  const cols = classCols(o.nursery);
  const sums: [string, keyof ExtractLine][] = [["KG", "kg"], ["Primary", "pri"], ["JHS", "jhs"], ["All levels", "all"]];
  const nCols = 2 + cols.length + sums.length;
  const sheets: Sheet[] = [];
  const used = new Set<string>();

  for (const c of data) {
    for (const g of c.groups) {
      const pub = g.label.startsWith("Public");
      let nm = safeName(`${c.name} ${pub ? "Public" : "Private"}`);
      for (let i = 2; used.has(nm); i++) nm = safeName(`${c.name} ${pub ? "Public" : "Private"} ${i}`);
      used.add(nm);
      const sh = new Sheet(nm);
      sh.widths = [40, 10, ...cols.map(() => 12), ...sums.map(() => 14)];
      sh.merge(1, 1, 1, nCols, { v: `${c.name} Circuit: ${g.label} (${g.lines.length})`, s: { font: F, sz: 20, b: true, color: pub ? "#146C43" : "#B35C00", v: "center" } });
      sh.heights.set(1, 34);
      sh.merge(2, 1, 2, nCols, { v: `${o.district}. Each school shows Boys, Girls and Total for every class, then its KG, Primary, JHS and All levels sums.`, s: { font: F, sz: 14, i: true, color: "#444444", wrap: true } });
      sh.heights.set(2, 40);
      let row = 4;
      sh.merge(row, 1, row, 2, { v: "School", s: head });
      cols.forEach((k, i) => sh.set(row, 3 + i, { v: k.label, s: head }));
      sums.forEach(([lbl], i) => sh.set(row, 3 + cols.length + i, { v: lbl === "All levels" ? "All levels" : `${lbl} total`, s: headGreen }));
      sh.heights.set(row, 46);
      sh.freeze = [row, 0];
      row++;
      const block = (l: ExtractLine, isTot: boolean) => {
        const nameS = isTot ? totName : name;
        sh.merge(row, 1, row + 2, 1, { v: l.name, s: nameS });
        const labs = ["Boys", "Girls", "Total"];
        for (let r = 0; r < 3; r++) {
          sh.set(row + r, 2, { v: labs[r], s: isTot ? totLab : lab });
          sh.heights.set(row + r, 22);
          const val = (p: [number, number]) => (r === 0 ? p[0] : r === 1 ? p[1] : T(p));
          cols.forEach((k, i) => sh.set(row + r, 3 + i, { v: val(l.cls[k.key]), s: isTot ? tot : r === 2 ? { ...num, b: true } : num }));
          sums.forEach(([, key], i) => sh.set(row + r, 3 + cols.length + i, { v: val(l[key] as [number, number]), s: isTot ? tot : { ...numSum, b: r === 2 } }));
        }
        row += 3;
      };
      g.lines.forEach((l) => block(l, false));
      block(g.total, true);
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
const trow = (cells: string, hdr = false) => `<w:tr><w:trPr><w:cantSplit/>${hdr ? "<w:tblHeader/>" : ""}<w:trHeight w:val="430" w:hRule="atLeast"/></w:trPr>${cells}</w:tr>`;

export function downloadExtractDocx(filename: string, data: ExtractCircuit[], o: ExtractOptions): void {
  const cols = classCols(o.nursery);
  const wSchool = 2700;
  const wAll = 1700;
  const PAGE_W = 16838 - 2 * 400; // A4 landscape, 0.7 cm side margins: the table fills the page width
  const wClass = Math.floor((PAGE_W - wSchool - wAll) / cols.length);
  const tableW = wSchool + cols.length * wClass + wAll;
  const grid = `<w:tblGrid><w:gridCol w:w="${wSchool}"/>${cols.map(() => `<w:gridCol w:w="${wClass}"/>`).join("")}<w:gridCol w:w="${wAll}"/></w:tblGrid>`;
  const borders = `<w:tblBorders>${["top", "left", "bottom", "right", "insideH", "insideV"].map((b) => `<w:${b} w:val="single" w:sz="6" w:space="0" w:color="7C8AA5"/>`).join("")}</w:tblBorders>`;
  const mar = `<w:tblCellMar><w:left w:w="40" w:type="dxa"/><w:right w:w="40" w:type="dxa"/></w:tblCellMar>`;
  const pair = (p: [number, number]) => `${n0(p[0])}/${n0(p[1])}`;
  const sumTxt = (p: [number, number]) => `${n0(p[0])}/${n0(p[1])}=${n0(T(p))}`;
  const nurIdx = cols.findIndex((k) => k.key === "nur");
  const body: string[] = [];

  for (const c of data) {
    for (const g of c.groups) {
      const pub = g.label.startsWith("Public");
      body.push(para(`${c.name} Circuit: ${g.label} (${g.lines.length})`, { sz: 36, b: true, color: pub ? "146C43" : "B35C00", before: true, after: 40 }));
      body.push(para("Each class shows Boys/Girls. Under it, the KG, Primary and JHS sums show Boys/Girls=Total. Nur. = Nursery/Creche.", { i: true, color: "444444", sz: 28, after: 100 }));

      const hdr = trow(
        tc(["School"], wSchool, { fill: "0A1F44", b: true, color: "FFFFFF", left: true }) +
          cols.map((k) => tc([k.label.replace("Nursery / Creche", "Nur.")], wClass, { fill: "0A1F44", b: true, color: "FFFFFF" })).join("") +
          tc(["All levels"], wAll, { fill: "1B5E20", b: true, color: "FFFFFF" }),
        true
      );
      const block = (l: ExtractLine, isTot: boolean) => {
        const fill = isTot ? "E3EBF7" : undefined;
        const sumFill = isTot ? "E3EBF7" : "EEF6EE";
        // row 1: school (merged down), each class Boys/Girls, All levels (merged down)
        const r1 =
          tc([l.name], wSchool, { left: true, b: isTot, fill, vm: "start" }) +
          cols.map((k, i) => tc([pair(l.cls[k.key])], wClass, { b: isTot, fill, vm: i === nurIdx ? "start" : undefined })).join("") +
          tc([`${n0(l.all[0])}/${n0(l.all[1])}`, `=${n0(T(l.all))}`], wAll, { b: true, fill: sumFill, vm: "start" });
        // row 2: the level sums, each spanning its own classes
        const kgSpan = cols.filter((k) => k.key === "kg1" || k.key === "kg2").length;
        const priSpan = PRIMARY_KEYS.length;
        const jhsSpan = JHS_KEYS.length;
        const r2 =
          tc([], wSchool, { vm: "cont", fill }) +
          (nurIdx >= 0 ? tc([], wClass, { vm: "cont", fill }) : "") +
          tc([`KG ${sumTxt(l.kg)}`], wClass * kgSpan, { span: kgSpan, b: true, fill: sumFill }) +
          tc([`Primary ${sumTxt(l.pri)}`], wClass * priSpan, { span: priSpan, b: true, fill: sumFill }) +
          tc([`JHS ${sumTxt(l.jhs)}`], wClass * jhsSpan, { span: jhsSpan, b: true, fill: sumFill }) +
          tc([], wAll, { vm: "cont", fill: sumFill });
        return trow(r1) + trow(r2);
      };
      body.push(
        `<w:tbl><w:tblPr><w:tblW w:w="${tableW}" w:type="dxa"/>${borders}<w:tblLayout w:type="fixed"/>${mar}</w:tblPr>${grid}` +
          hdr +
          g.lines.map((l) => block(l, false)).join("") +
          block(g.total, true) +
          `</w:tbl>`
      );
    }
  }
  if (body.length === 0) body.push(para("Nothing to show.", {}));

  const doc =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>` +
    body.join("") +
    `<w:sectPr><w:pgSz w:w="16838" w:h="11906" w:orient="landscape"/><w:pgMar w:top="500" w:right="400" w:bottom="500" w:left="400" w:header="300" w:footer="300" w:gutter="0"/></w:sectPr></w:body></w:document>`;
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
