import { tintSignatureBlue } from "@/lib/signatureImage";
import { RATING_LABEL, type StudentHistory } from "@services/cloud/AcademicHistoryService";
import type { SchoolRow } from "@/types/database";
import type { TemplateSettings } from "@models/TemplateSettings";

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);
const show = (n: number | null) => (n === null ? "-" : String(n));

function longDate(iso: string | null | undefined): string {
  if (!iso) return "-";
  const d = new Date(iso);
  return isNaN(d.getTime()) ? "-" : d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
}

function shortName(name: string): string {
  const words = name.replace(/[^A-Za-z0-9\s]/g, " ").split(/\s+/).filter((w) => w && !["of", "and", "the", "for"].includes(w.toLowerCase()));
  return words.length <= 1 ? (words[0] ?? "SCHOOL").slice(0, 8).toUpperCase() : words.map((w) => w[0]).join("").slice(0, 6).toUpperCase();
}

export function transcriptFileName(h: StudentHistory, school: SchoolRow | null): string {
  const clean = h.fullName.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim();
  return `${clean} - Academic Transcript${school ? ` - ${shortName(school.name)}` : ""}`;
}

/** Official academic transcript: school letterhead, learner particulars, every term, grade key and the
 *  head teacher's certification with signature (printed in blue). Opens a print window; "Save as PDF" keeps it. */
export async function printTranscript(
  h: StudentHistory,
  school: SchoolRow | null,
  settings: TemplateSettings | null,
  opts: { reference: string; districtName?: string | null; win?: Window | null },
): Promise<void> {
  const w = opts.win ?? window.open("", "_blank", "width=900,height=1100");
  if (!w) {
    alert("Please allow pop-ups for this site to print the transcript.");
    return;
  }
  const s = h.student;
  const schoolName = school?.name ?? "School";
  const headName = settings?.headTeacherName || school?.head_teacher_name || "";
  const headTitle = settings?.signatureTitleHeadTeacher || "Headteacher";
  let sig: string | null = settings?.headTeacherSignatureDataUrl ?? null;
  if (sig) {
    try {
      sig = await tintSignatureBlue(sig);
    } catch {
      /* keep the original picture */
    }
  }
  const now = new Date();
  const ref = opts.reference;
  const oldest = h.terms[h.terms.length - 1];
  const newest = h.terms[0];
  const period = oldest && newest ? (oldest.termId === newest.termId ? `${newest.yearLabel} ${newest.termName}` : `${oldest.yearLabel} ${oldest.termName} to ${newest.yearLabel} ${newest.termName}`) : "-";
  const statusLabel = s.status.replace("_", " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
  const idLine = school
    ? [school.school_code ? `School code: ${school.school_code}` : "", school.circuit ? `Circuit: ${school.circuit}` : "", opts.districtName ? `District: ${opts.districtName}` : "", school.region ? `Region: ${school.region}` : ""].filter(Boolean).join("  |  ")
    : "";
  const addrLine = school
    ? [school.postal_address ? `Postal: ${school.postal_address}` : "", school.physical_address ? `Location: ${school.physical_address}` : "", school.digital_address ? `Digital address: ${school.digital_address}` : ""].filter(Boolean).join("  |  ")
    : "";
  const contactLine = school
    ? [school.telephone ? `Tel: ${school.telephone}` : "", school.email ? `Email: ${school.email}` : "", school.website ? `Web: ${school.website}` : ""].filter(Boolean).join("  |  ")
    : "";

  const terms = h.terms
    .slice()
    .reverse() // oldest first reads like a transcript
    .map((t) => {
      const body =
        t.subjects.length === 0 && t.skillAreas.length > 0
          ? t.skillAreas
              .map(
                (g) => `<div class="area">${esc(g.area)}</div><table><tbody>${g.skills
                  .map((k) => `<tr><td>${esc(k.description)}</td><td class="c w">${esc(k.label)}</td></tr>`)
                  .join("")}</tbody></table>`,
              )
              .join("")
          : `<table><thead><tr><th>Subject</th><th class="c w">SBA</th><th class="c w">Exam</th><th class="c w">Total</th><th class="c w">Grade</th></tr></thead><tbody>${
              t.subjects
                .map((x) => `<tr><td>${esc(x.name)}</td><td class="c">${show(x.sba)}</td><td class="c">${show(x.exam)}</td><td class="c"><b>${show(x.total)}</b></td><td class="c">${esc(x.grade)}</td></tr>`)
                .join("") || `<tr><td colspan="5">No scores recorded for this term.</td></tr>`
            }</tbody></table>`;
      const summary = [t.subjects.length ? `<b>Average:</b> ${t.average ?? "-"}${t.overallGrade ? ` (${esc(t.overallGrade)})` : ""}` : "", t.daysPresent !== null ? `<b>Days present:</b> ${t.daysPresent}` : ""].filter(Boolean).join(" &nbsp;&nbsp; ");
      const remarks = t.remarks.map((r) => `<div class="rm"><b>${esc(r.label)}:</b> ${esc(r.text)}</div>`).join("");
      return `<section><div class="th"><span>${esc(t.yearLabel)} &middot; ${esc(t.termName)}</span><span>${esc(t.className)}</span></div>${body}${summary ? `<div class="sum">${summary}</div>` : ""}${remarks}</section>`;
    })
    .join("");

  const hasSkills = h.terms.some((t) => t.skillAreas.length > 0);
  const keyParts: string[] = [];
  if (h.gradeKey.length) keyParts.push(`<b>Grading key:</b> ${h.gradeKey.map((g) => `${esc(g.code)} = ${esc(g.label)} (${g.min}-${g.max})`).join(" &nbsp;|&nbsp; ")}`);
  if (hasSkills) keyParts.push(`<b>Kindergarten ratings:</b> ${["G", "S", "B", "X", "O"].map((k) => `${RATING_LABEL[k]}`).join(", ")}`);

  const watermark = `<div class="wm"><div class="in">${school?.logo_data_url ? `<img src="${esc(school.logo_data_url)}" alt="">` : ""}<div class="t">OFFICIAL TRANSCRIPT</div></div></div>`;
  w.document.open();
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(transcriptFileName(h, school))}</title>
<style>
  @page{size:A4 portrait;margin:12mm 14mm 12mm}
  *{box-sizing:border-box} body{font-family:Georgia,"Times New Roman",serif;color:#111;font-size:11px;margin:0}
  .sans{font-family:Arial,Helvetica,sans-serif}
  .head{text-align:center;border-bottom:3px double #111;padding-bottom:6px;margin-bottom:8px}
  .head img{height:56px;margin-bottom:3px} .head h1{font-size:20px;margin:0;letter-spacing:1px;text-transform:uppercase}
  .head p{margin:2px 0;font-size:10.5px;color:#333}
  .title{text-align:center;font-size:16px;letter-spacing:3px;font-weight:bold;margin:8px 0 2px}
  .ref{text-align:center;font-size:10px;color:#444;margin-bottom:10px}
  .bio{width:100%;border-collapse:collapse;margin-bottom:12px}
  .bio td{border:1px solid #888;padding:4px 7px;font-size:11px} .bio td.k{background:#f1f1f1;width:17%;font-weight:bold}
  section{margin-bottom:9px}
  .th,.area{break-after:avoid;page-break-after:avoid}
  tr{break-inside:avoid;page-break-inside:avoid}
  thead{display:table-header-group}
  .th{display:flex;justify-content:space-between;background:#e9eef8;border:1px solid #777;padding:4px 8px;font-weight:bold;font-size:12px}
  table{width:100%;border-collapse:collapse} table:not(.bio) td,th{border:1px solid #999;padding:2px 6px;text-align:left;font-size:10.5px}
  th{background:#f5f5f5} .c{text-align:center} .w{width:80px}
  .area{margin:4px 0 1px;font-weight:bold;font-size:10.5px} .sum{margin:4px 0 2px;font-size:11px} .rm{font-size:10.5px;color:#333;margin:1px 0}
  .key{font-size:10px;color:#333;margin:6px 0 12px;line-height:1.5}
  .cert{break-inside:avoid;page-break-inside:avoid;margin-top:10px;border-top:1px solid #555;padding-top:6px}
  .cert p{margin:0 0 6px;font-size:11px}
  .sign{display:flex;justify-content:space-between;align-items:flex-end;margin-top:6px}
  .stamp{width:110px;height:76px;border:1.5px dashed #888;display:flex;align-items:center;justify-content:center;font-size:10px;color:#777;font-family:Arial,sans-serif}
  .sigbox{width:250px;text-align:center}
  .sigbox img{display:block;margin:0 auto -4px;max-height:52px;max-width:210px;object-fit:contain}
  .sigline{border-top:1px solid #111;padding-top:3px;font-weight:bold;min-height:15px}
  .role{font-size:10.5px;color:#333;font-family:Arial,sans-serif}
  .wm{position:fixed;top:0;left:0;right:0;bottom:0;display:flex;flex-direction:column;align-items:center;justify-content:center;z-index:-1;pointer-events:none;-webkit-print-color-adjust:exact;print-color-adjust:exact}
  .wm .in{transform:rotate(-30deg);display:flex;flex-direction:column;align-items:center;gap:14px;opacity:.09}
  .wm img{width:300px;max-height:300px;object-fit:contain}
  .wm .t{font-family:Arial,Helvetica,sans-serif;font-weight:bold;font-size:54px;letter-spacing:6px;color:#1a2a55;white-space:nowrap}
  .foot{margin-top:8px;font-size:9.5px;color:#555;text-align:center;font-family:Arial,sans-serif}
</style></head><body>
${watermark}
<div class="head">${school?.logo_data_url ? `<img src="${esc(school.logo_data_url)}" alt="">` : ""}<h1>${esc(schoolName)}</h1>
${idLine ? `<p><b>${esc(idLine)}</b></p>` : ""}${addrLine ? `<p>${esc(addrLine)}</p>` : ""}${contactLine ? `<p>${esc(contactLine)}</p>` : ""}${school?.motto ? `<p><i>${esc(school.motto)}</i></p>` : ""}</div>
<div class="title">OFFICIAL ACADEMIC TRANSCRIPT</div>
<div class="ref sans">Reference: ${esc(ref)} &nbsp;&nbsp;|&nbsp;&nbsp; Date issued: ${esc(longDate(now.toISOString()))}</div>
<table class="bio sans"><tbody>
<tr><td class="k">Full name</td><td>${esc(h.fullName)}</td><td class="k">Student ID</td><td>${esc(s.student_id)}</td></tr>
<tr><td class="k">Gender</td><td>${s.gender === "M" ? "Male" : "Female"}</td><td class="k">Date of birth</td><td>${esc(longDate(s.date_of_birth))}</td></tr>
<tr><td class="k">Admission no.</td><td>${esc(s.admission_number || "-")}</td><td class="k">Nationality</td><td>${esc(s.nationality || "-")}</td></tr>
<tr><td class="k">Period covered</td><td>${esc(period)}</td><td class="k">Status</td><td>${esc(statusLabel)}</td></tr>
</tbody></table>
${terms || `<p>No academic records are on file for this learner.</p>`}
${keyParts.length ? `<div class="key sans">${keyParts.join("<br>")}</div>` : ""}
<div class="cert"><p>I certify that this transcript is a true record of the academic performance of the above-named learner, as held in the records of ${esc(schoolName)}.</p>
<div class="sign"><div class="stamp">School stamp</div>
<div class="sigbox">${sig ? `<img src="${esc(sig)}" alt="">` : ""}<div class="sigline">${esc(headName || " ")}</div><div class="role">${esc(headTitle)}</div><div class="role">Date: ${esc(longDate(now.toISOString()))}</div></div></div>
<div class="foot">This transcript is valid only with the ${esc(headTitle.toLowerCase())}'s signature and the school stamp.</div></div>
<script>window.onload=function(){setTimeout(function(){window.print()},350)}</script></body></html>`);
  w.document.close();
}
