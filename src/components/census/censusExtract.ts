/**
 * Enrolment extract: one circuit per page / sheet, Public schools then Private schools, class-by-class boys and
 * girls side by side, plus KG / Primary / JHS sums for every school. Written as a real Excel workbook and a real
 * Word document (both built here, no library).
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
  const NAVY = "#0A1F44";
  const head = { b: true, color: "#FFFFFF", fill: NAVY, h: "center" as const, v: "center" as const, wrap: true, border: "#8FA3C2" };
  const sub = { b: true, color: "#0A1F44", fill: "#DCE6F5", h: "center" as const, border: "#8FA3C2", sz: 10 };
  const cell = { border: "#C9D3E3", fmt: "#,##0", h: "center" as const };
  const nameCell = { border: "#C9D3E3" };
  const sumCell = { border: "#C9D3E3", fmt: "#,##0", h: "center" as const, fill: "#EEF6EE" };
  const totName = { b: true, fill: "#E3EBF7", border: "#8FA3C2" };
  const totCell = { b: true, fill: "#E3EBF7", border: "#8FA3C2", fmt: "#,##0", h: "center" as const };
  const cols = classCols(o.nursery);
  const levels: [string, keyof ExtractLine][] = [["KG", "kg"], ["Primary", "pri"], ["JHS", "jhs"], ["All levels", "all"]];
  const sheets: Sheet[] = [];

  // Summary sheet
  const sm = new Sheet("Summary");
  sm.widths = [34, 12, 12, 12, 12, 12, 12];
  sm.merge(1, 1, 1, 7, { v: `${o.district}: enrolment by circuit`, s: { b: true, sz: 16, color: NAVY } });
  ["Circuit", "Public schools", "Private schools", "Boys", "Girls", "Total", ""].forEach((h, i) => h && sm.set(3, i + 1, { v: h, s: head }));
  let r = 4;
  const grand = sum(data.map((c) => c.total), "All circuits");
  let gPub = 0;
  let gPri = 0;
  for (const c of data) {
    const pub = c.groups.find((g) => g.label.startsWith("Public"))?.lines.length ?? 0;
    const pri = c.groups.find((g) => g.label.startsWith("Private"))?.lines.length ?? 0;
    gPub += pub;
    gPri += pri;
    sm.set(r, 1, { v: c.name, s: nameCell });
    [pub, pri, c.total.all[0], c.total.all[1], T(c.total.all)].forEach((x, i) => sm.set(r, i + 2, { v: x, s: cell }));
    r++;
  }
  sm.set(r, 1, { v: "All circuits", s: totName });
  [gPub, gPri, grand.all[0], grand.all[1], T(grand.all)].forEach((x, i) => sm.set(r, i + 2, { v: x, s: totCell }));
  sheets.push(sm);

  const used = new Set<string>(["Summary"]);
  for (const c of data) {
    let nm = safeName(c.name + " circuit");
    for (let i = 2; used.has(nm); i++) nm = safeName(c.name + " " + i);
    used.add(nm);
    const sh = new Sheet(nm);
    const lastCol = 2 + cols.length * 2 + levels.length * 3;
    sh.widths = [5, 34, ...cols.flatMap(() => [6.5, 6.5]), ...levels.flatMap(() => [8, 8, 9])];
    sh.merge(1, 1, 1, lastCol, { v: `${c.name} Circuit: enrolment by class`, s: { b: true, sz: 16, color: NAVY } });
    sh.merge(2, 1, 2, lastCol, { v: `${o.district}. Boys and girls side by side for each class; KG, Primary and JHS sums for every school.`, s: { i: true, color: "#444444" } });
    let row = 4;
    for (const g of c.groups) {
      sh.merge(row, 1, row, lastCol, { v: `${g.label} (${g.lines.length})`, s: { b: true, sz: 13, color: "#FFFFFF", fill: g.label.startsWith("Public") ? "#198754" : "#B35C00", v: "center" } });
      row++;
      // header: two rows
      sh.merge(row, 1, row + 1, 1, { v: "No.", s: head });
      sh.merge(row, 2, row + 1, 2, { v: "School", s: head });
      let col = 3;
      for (const k of cols) {
        sh.merge(row, col, row, col + 1, { v: k.label, s: head });
        sh.set(row + 1, col, { v: "Boys", s: sub });
        sh.set(row + 1, col + 1, { v: "Girls", s: sub });
        col += 2;
      }
      for (const [lab] of levels) {
        sh.merge(row, col, row, col + 2, { v: lab === "All levels" ? "All levels" : `${lab} total`, s: { ...head, fill: "#1B5E20" } });
        ["Boys", "Girls", "Total"].forEach((x, i) => sh.set(row + 1, col + i, { v: x, s: sub }));
        col += 3;
      }
      row += 2;
      const put = (l: ExtractLine, idx: number | null, isTotal: boolean) => {
        sh.set(row, 1, { v: idx, s: isTotal ? totName : nameCell });
        sh.set(row, 2, { v: l.name, s: isTotal ? totName : nameCell });
        let cc = 3;
        for (const k of cols) {
          sh.set(row, cc, { v: l.cls[k.key][0], s: isTotal ? totCell : cell });
          sh.set(row, cc + 1, { v: l.cls[k.key][1], s: isTotal ? totCell : cell });
          cc += 2;
        }
        for (const [, key] of levels) {
          const p = l[key] as [number, number];
          sh.set(row, cc, { v: p[0], s: isTotal ? totCell : sumCell });
          sh.set(row, cc + 1, { v: p[1], s: isTotal ? totCell : sumCell });
          sh.set(row, cc + 2, { v: T(p), s: isTotal ? totCell : { ...sumCell, b: true } });
          cc += 3;
        }
        row++;
      };
      g.lines.forEach((l, i) => put(l, i + 1, false));
      put(g.total, null, true);
      row += 1;
    }
    sh.merge(row, 1, row, 2, { v: `${c.name} circuit total`, s: totName });
    let cc = 3;
    for (const k of cols) {
      sh.set(row, cc, { v: c.total.cls[k.key][0], s: totCell });
      sh.set(row, cc + 1, { v: c.total.cls[k.key][1], s: totCell });
      cc += 2;
    }
    for (const [, key] of levels) {
      const p = c.total[key] as [number, number];
      [p[0], p[1], T(p)].forEach((x, i) => sh.set(row, cc + i, { v: x, s: totCell }));
      cc += 3;
    }
    sh.freeze = [0, 2];
    sheets.push(sh);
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

function para(text: string, o: { sz?: number; b?: boolean; i?: boolean; color?: string; before?: boolean; after?: number } = {}): string {
  return (
    `<w:p><w:pPr>${o.before ? "<w:pageBreakBefore/>" : ""}<w:spacing w:before="0" w:after="${o.after ?? 80}"/></w:pPr>` +
    `<w:r><w:rPr>${o.b ? "<w:b/>" : ""}${o.i ? "<w:i/>" : ""}${o.color ? `<w:color w:val="${o.color}"/>` : ""}<w:sz w:val="${o.sz ?? 20}"/></w:rPr><w:t xml:space="preserve">${xe(text)}</w:t></w:r></w:p>`
  );
}
function tc(text: string, w: number, o: { fill?: string; b?: boolean; color?: string; left?: boolean; span?: number } = {}): string {
  return (
    `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/>${o.span ? `<w:gridSpan w:val="${o.span}"/>` : ""}${o.fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${o.fill}"/>` : ""}<w:vAlign w:val="center"/></w:tcPr>` +
    `<w:p><w:pPr><w:spacing w:before="20" w:after="20"/><w:jc w:val="${o.left ? "left" : "center"}"/></w:pPr><w:r><w:rPr>${o.b ? "<w:b/>" : ""}${o.color ? `<w:color w:val="${o.color}"/>` : ""}<w:sz w:val="14"/></w:rPr><w:t xml:space="preserve">${xe(text)}</w:t></w:r></w:p></w:tc>`
  );
}

export function downloadExtractDocx(filename: string, data: ExtractCircuit[], o: ExtractOptions): void {
  const cols = classCols(o.nursery);
  const wSchool = 2800;
  const wClass = o.nursery ? 700 : 780;
  const wSum = 1000;
  const grid = `<w:tblGrid><w:gridCol w:w="${wSchool}"/>${cols.map(() => `<w:gridCol w:w="${wClass}"/>`).join("")}${[0, 1, 2, 3].map(() => `<w:gridCol w:w="${wSum}"/>`).join("")}</w:tblGrid>`;
  const borders = `<w:tblBorders>${["top", "left", "bottom", "right", "insideH", "insideV"].map((b) => `<w:${b} w:val="single" w:sz="4" w:space="0" w:color="9AA7BD"/>`).join("")}</w:tblBorders>`;
  const pair = (p: [number, number]) => `${n0(p[0])} / ${n0(p[1])}`;
  const sumTxt = (p: [number, number]) => `${n0(p[0])} / ${n0(p[1])} = ${n0(T(p))}`;
  const body: string[] = [];

  // Summary page
  body.push(para(`${o.district}: enrolment by circuit`, { sz: 32, b: true, color: "0A1F44", after: 60 }));
  body.push(para("Enrolment extract. One circuit per page follows; Public schools are listed apart from Private schools.", { i: true, color: "444444", after: 160 }));
  const sw = [4200, 1500, 1500, 1500, 1500, 1500];
  const sRow = (cells: string[], hdr: boolean, tot = false) =>
    `<w:tr>${hdr ? "<w:trPr><w:tblHeader/></w:trPr>" : ""}${cells.map((c, i) => tc(c, sw[i], { fill: hdr ? "0A1F44" : tot ? "E3EBF7" : undefined, b: hdr || tot, color: hdr ? "FFFFFF" : undefined, left: i === 0 })).join("")}</w:tr>`;
  const grand = sum(data.map((c) => c.total), "All");
  let gp = 0;
  let gv = 0;
  const sRows = data.map((c) => {
    const pub = c.groups.find((g) => g.label.startsWith("Public"))?.lines.length ?? 0;
    const pri = c.groups.find((g) => g.label.startsWith("Private"))?.lines.length ?? 0;
    gp += pub;
    gv += pri;
    return sRow([c.name, String(pub), String(pri), n0(c.total.all[0]), n0(c.total.all[1]), n0(T(c.total.all))], false);
  });
  body.push(
    `<w:tbl><w:tblPr><w:tblW w:w="${sw.reduce((a, b) => a + b, 0)}" w:type="dxa"/>${borders}<w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid>${sw.map((w) => `<w:gridCol w:w="${w}"/>`).join("")}</w:tblGrid>` +
      sRow(["Circuit", "Public schools", "Private schools", "Boys", "Girls", "Total"], true) +
      sRows.join("") +
      sRow(["All circuits", String(gp), String(gv), n0(grand.all[0]), n0(grand.all[1]), n0(T(grand.all))], false, true) +
      `</w:tbl>`
  );

  for (const c of data) {
    body.push(para(`${c.name} Circuit`, { sz: 30, b: true, color: "0A1F44", before: true, after: 40 }));
    body.push(para("Each class shows Boys / Girls. The KG, Primary, JHS and All levels columns show Boys / Girls = Total.", { i: true, color: "444444", sz: 16, after: 100 }));
    for (const g of c.groups) {
      const pub = g.label.startsWith("Public");
      body.push(para(`${g.label} (${g.lines.length})`, { sz: 22, b: true, color: pub ? "198754" : "B35C00", after: 60 }));
      const hdr =
        `<w:tr><w:trPr><w:tblHeader/></w:trPr>${tc("School", wSchool, { fill: "0A1F44", b: true, color: "FFFFFF", left: true })}` +
        cols.map((k) => tc(k.label, wClass, { fill: "0A1F44", b: true, color: "FFFFFF" })).join("") +
        ["KG", "Primary", "JHS", "All levels"].map((x) => tc(x, wSum, { fill: "1B5E20", b: true, color: "FFFFFF" })).join("") +
        `</w:tr>`;
      const line = (l: ExtractLine, tot: boolean) =>
        `<w:tr><w:trPr><w:cantSplit/></w:trPr>${tc(l.name, wSchool, { left: true, b: tot, fill: tot ? "E3EBF7" : undefined })}` +
        cols.map((k) => tc(pair(l.cls[k.key]), wClass, { b: tot, fill: tot ? "E3EBF7" : undefined })).join("") +
        [l.kg, l.pri, l.jhs, l.all].map((p) => tc(sumTxt(p), wSum, { b: true, fill: tot ? "E3EBF7" : "EEF6EE" })).join("") +
        `</w:tr>`;
      body.push(
        `<w:tbl><w:tblPr><w:tblW w:w="${wSchool + cols.length * wClass + 4 * wSum}" w:type="dxa"/>${borders}<w:tblLayout w:type="fixed"/></w:tblPr>${grid}` +
          hdr +
          g.lines.map((l) => line(l, false)).join("") +
          line(g.total, true) +
          `</w:tbl>`
      );
      body.push(para("", { after: 120 }));
    }
    body.push(para(`${c.name} circuit total: ${sumTxt(c.total.all)} (Boys / Girls = Total)`, { b: true, sz: 18 }));
  }

  const doc =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>` +
    body.join("") +
    `<w:sectPr><w:pgSz w:w="16838" w:h="11906" w:orient="landscape"/><w:pgMar w:top="567" w:right="567" w:bottom="567" w:left="567" w:header="400" w:footer="400" w:gutter="0"/></w:sectPr></w:body></w:document>`;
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
