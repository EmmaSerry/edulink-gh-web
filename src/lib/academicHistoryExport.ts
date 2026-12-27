import { downloadBook, Sheet, type St } from "@components/census/xlsxBook";
import type { StudentHistory } from "@services/cloud/AcademicHistoryService";

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);
const show = (n: number | null) => (n === null ? "" : String(n));

export function historyFileName(h: StudentHistory, ext: string): string {
  const clean = h.fullName.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim();
  return `${clean} - Academic history.${ext}`;
}

const HEAD: St = { b: true, fill: "#DDEBF7", h: "center", v: "center", wrap: true, border: "#000000", sz: 10 };
const CELL: St = { border: "#000000", sz: 10, v: "center" };
const CELLC: St = { ...CELL, h: "center" };

export function downloadHistoryWorkbook(h: StudentHistory, schoolName: string): void {
  const a = new Sheet("Scores by term");
  a.set(1, 1, { v: `${schoolName} - academic history`, s: { b: true, sz: 14 } });
  a.set(2, 1, { v: `${h.fullName}   (${h.student.student_id})`, s: { b: true, sz: 11 } });
  ["Academic year", "Term", "Class", "Subject", "SBA", "Exam", "Total", "Grade"].forEach((t, i) => a.set(4, i + 1, { v: t, s: HEAD }));
  let r = 5;
  h.terms.forEach((t) => {
    t.subjects.forEach((s) => {
      a.set(r, 1, { v: t.yearLabel, s: CELL });
      a.set(r, 2, { v: t.termName, s: CELL });
      a.set(r, 3, { v: t.className, s: CELL });
      a.set(r, 4, { v: s.name, s: CELL });
      a.set(r, 5, { v: s.sba ?? "", s: CELLC });
      a.set(r, 6, { v: s.exam ?? "", s: CELLC });
      a.set(r, 7, { v: s.total ?? "", s: CELLC });
      a.set(r, 8, { v: s.grade, s: CELLC });
      r++;
    });
  });
  a.widths = [14, 12, 14, 30, 9, 9, 9, 9];
  a.freeze = [4, 0];

  const b = new Sheet("Term summary");
  ["Academic year", "Term", "Class", "Average", "Overall grade", "Days present", "Class teacher's remark", "Head teacher's remark"].forEach((t, i) => b.set(1, i + 1, { v: t, s: HEAD }));
  h.terms.forEach((t, i) => {
    const rm = (label: string) => t.remarks.find((x) => x.label === label)?.text ?? "";
    b.set(i + 2, 1, { v: t.yearLabel, s: CELL });
    b.set(i + 2, 2, { v: t.termName, s: CELL });
    b.set(i + 2, 3, { v: t.className, s: CELL });
    b.set(i + 2, 4, { v: t.average ?? "", s: CELLC });
    b.set(i + 2, 5, { v: t.overallGrade, s: CELLC });
    b.set(i + 2, 6, { v: t.daysPresent ?? "", s: CELLC });
    b.set(i + 2, 7, { v: rm("Class teacher"), s: { ...CELL, wrap: true } });
    b.set(i + 2, 8, { v: rm("Head teacher"), s: { ...CELL, wrap: true } });
  });
  b.widths = [14, 12, 14, 10, 12, 12, 40, 40];
  b.freeze = [1, 0];
  const hasSkills = h.terms.some((t) => t.skillAreas.length > 0);
  const sheets = [b, a];
  if (hasSkills) {
    const k = new Sheet("Kindergarten skills");
    ["Academic year", "Term", "Class", "Learning area", "Skill", "Rating"].forEach((t, i) => k.set(1, i + 1, { v: t, s: HEAD }));
    let kr = 2;
    h.terms.forEach((t) =>
      t.skillAreas.forEach((g) =>
        g.skills.forEach((s) => {
          [t.yearLabel, t.termName, t.className, g.area, s.description, s.label].forEach((v, i) => k.set(kr, i + 1, { v, s: i === 4 ? { ...CELL, wrap: true } : CELL }));
          kr++;
        }),
      ),
    );
    k.widths = [14, 12, 14, 26, 60, 18];
    k.freeze = [1, 0];
    sheets.push(k);
  }
  downloadBook(historyFileName(h, "xlsx"), sheets);
}

/** Short plain-text summary for sharing by SMS, WhatsApp or email. */
export function historyText(h: StudentHistory, schoolName: string): string {
  const lines = [`${schoolName}`, `Academic history: ${h.fullName} (${h.student.student_id})`, ""];
  h.terms.forEach((t) => {
    lines.push(`${t.yearLabel} ${t.termName} - ${t.className}${t.subjects.length ? `: average ${t.average ?? "-"}${t.overallGrade ? ` (${t.overallGrade})` : ""}` : ""}${t.daysPresent !== null ? `, present ${t.daysPresent} days` : ""}`);
    t.subjects.forEach((s) => lines.push(`  ${s.name}: ${s.total ?? "-"}${s.grade ? ` (${s.grade})` : ""}`));
    t.skillAreas.forEach((g) => {
      lines.push(`  ${g.area}:`);
      g.skills.forEach((s) => lines.push(`    - ${s.description}: ${s.label}`));
    });
    lines.push("");
  });
  return lines.join("\n").trim();
}

/** Opens a clean printable copy; choose "Save as PDF" in the print window to keep a PDF. */
export function printHistory(h: StudentHistory, schoolName: string): void {
  const w = window.open("", "_blank", "width=900,height=1000");
  if (!w) {
    alert("Please allow pop-ups for this site to print.");
    return;
  }
  const blocks = h.terms
    .map(
      (t) => `<section><h3>${esc(t.yearLabel)} &middot; ${esc(t.termName)} &middot; ${esc(t.className)}</h3>
${t.subjects.length === 0 && t.skillAreas.length > 0 ? t.skillAreas.map((g) => `<p class="rm"><b>${esc(g.area)}</b></p><table><tbody>${g.skills.map((s) => `<tr><td>${esc(s.description)}</td><td class="c" style="width:120px">${esc(s.label)}</td></tr>`).join("")}</tbody></table>`).join("") : `<table><thead><tr><th>Subject</th><th>SBA</th><th>Exam</th><th>Total</th><th>Grade</th></tr></thead><tbody>${t.subjects.map((s) => `<tr><td>${esc(s.name)}</td><td class="c">${show(s.sba)}</td><td class="c">${show(s.exam)}</td><td class="c">${show(s.total)}</td><td class="c">${esc(s.grade)}</td></tr>`).join("") || `<tr><td colspan="5">No scores recorded.</td></tr>`}</tbody></table>`}
<p class="sum">${t.subjects.length ? `<b>Average:</b> ${t.average ?? "-"} ${t.overallGrade ? `(${esc(t.overallGrade)})` : ""}` : ""} ${t.daysPresent !== null ? `&nbsp; <b>Days present:</b> ${t.daysPresent}` : ""}</p>
${t.remarks.map((r) => `<p class="rm"><b>${esc(r.label)}:</b> ${esc(r.text)}</p>`).join("")}</section>`,
    )
    .join("");
  w.document.open();
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(historyFileName(h, "").replace(/\.$/, ""))}</title>
<style>@page{size:A4;margin:14mm} body{font-family:Arial,Helvetica,sans-serif;color:#111;font-size:12px}
h1{font-size:18px;margin:0} h2{font-size:14px;margin:2px 0 12px;font-weight:normal;color:#444}
h3{font-size:13px;margin:0 0 4px;background:#eef3fb;padding:5px 8px}
section{margin-bottom:14px;page-break-inside:avoid} table{width:100%;border-collapse:collapse}
th,td{border:1px solid #999;padding:3px 6px;text-align:left} th{background:#f2f2f2} .c{text-align:center}
.sum{margin:4px 0}.rm{margin:2px 0;color:#333}</style></head><body>
<h1>${esc(schoolName)}</h1><h2>Academic history: <b>${esc(h.fullName)}</b> (${esc(h.student.student_id)})</h2>${blocks}
<script>window.onload=function(){setTimeout(function(){window.print()},300)}</script></body></html>`);
  w.document.close();
}
