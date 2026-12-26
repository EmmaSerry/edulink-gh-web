/**
 * Excel exports in the exact layouts the Ghana Education Service asks for:
 *   - RSC "Basic Baseline Tool" workbook (9 sheets)
 *   - GSFP "All public KG & primary schools data" sheet
 * Built from the school returns and staff records; formulas (totals) are live in Excel.
 */
import { downloadBook, Sheet, colName, type St } from "@components/census/xlsxBook";
import { AGE_CLASSES, AGE_ROWS, LEVELS, SHS_AGES, SHS_GRADES, SHS_MOVES, SHS_PROGRAMMES, progKey, shsAgeKey, shsAgeLabel, OFFICE_ROWS, OFFICIAL_AGE, RSC_RANKS, ageKey, ageLabel, officeRowIndex, type Level, type StaffRow } from "./emisModel";
import { officeIsBaseline, schoolRankCounts, type Baseline, type SchoolView } from "./emisStats";

const BLACK = "#000000";
const H: St = { b: true, fill: "#DDEBF7", h: "center", v: "center", wrap: true, border: BLACK, sz: 10 };
const D: St = { border: BLACK, sz: 10, v: "center" };
const DC: St = { ...D, h: "center" };
const TOT: St = { ...D, b: true, fill: "#F2F2F2", h: "center" };

const numIf = (x: string | null | undefined): string | number => (x && /^\d{1,15}$/.test(x) ? Number(x) : x ?? "");
const fmtD = (iso: string | null | undefined) => {
  if (!iso) return "";
  const d = new Date(iso);
  return isNaN(d.getTime()) ? "" : `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
};
const yearsSince = (iso: string | null | undefined): number | "" => {
  if (!iso) return "";
  const t = new Date(iso).getTime();
  return isNaN(t) ? "" : Math.max(0, Math.floor((Date.now() - t) / (365.25 * 86400000)));
};
const sortViews = (v: SchoolView[]) => [...v].sort((a, b) => a.circuit.localeCompare(b.circuit) || a.school.name.localeCompare(b.school.name));

export interface ExportOpts { views: SchoolView[]; staff: StaffRow[]; district: string; period: string; status: "all" | "public" | "private"; baseline?: Baseline }

function schoolsFor(o: ExportOpts, need: (v: SchoolView) => boolean) {
  return sortViews(o.views.filter((v) => v.ret && (o.status === "all" || v.status === o.status) && need(v)));
}
const basic = (v: SchoolView) => v.levels.kg || v.levels.pri || v.levels.jhs;

function head(sh: Sheet, r: number, c: number, text: string, r2 = r, c2 = c, st: St = H) { sh.merge(r, c, r2, c2, { v: text, s: st }); }
function fixed(sh: Sheet, rows: number, labels: string[]) { labels.forEach((l, i) => head(sh, 1, i + 1, l, rows, i + 1)); }

export function downloadRscWorkbook(o: ExportOpts) {
  const DIST = o.district.toUpperCase();
  const schools = schoolsFor(o, basic);
  const sheets: Sheet[] = [];

  /* 1 ---- STAND ALONE SCHOOLS */
  {
    const sh = new Sheet("STAND ALONE SCHOOLS");
    sh.widths = [6, 28, 10, 10, 10, 12, 12, 12, 14, 22];
    head(sh, 1, 1, "SN", 2, 1); head(sh, 1, 2, "METRO./MUN./DISTRICTS", 2, 2); head(sh, 1, 3, "NUMBER OF STAND ALONE", 1, 10);
    ["KG", "PRI", "JHS", "KG & PRI", "KG & JHS", "PRI & JHS", "KG, PRI & JHS", "TOTAL SCHOOLS IN DISTRICT (By headteachers)"].forEach((l, i) => sh.set(2, 3 + i, { v: l, s: H }));
    const cnt = [0, 0, 0, 0, 0, 0, 0];
    schools.forEach((v) => {
      const { kg, pri, jhs } = v.levels;
      const i = kg && pri && jhs ? 6 : kg && pri ? 3 : kg && jhs ? 4 : pri && jhs ? 5 : kg ? 0 : pri ? 1 : 2;
      cnt[i]++;
    });
    sh.set(3, 1, { v: 1, s: DC }); sh.set(3, 2, { v: DIST, s: D });
    cnt.forEach((x, i) => sh.set(3, 3 + i, { v: x, s: DC }));
    sh.set(3, 10, { f: "SUM(C3:I3)", s: TOT });
    sh.heights.set(2, 45);
    sheets.push(sh);
  }

  /* 2 ---- SCHOOL LEVELS */
  {
    const sh = new Sheet("SCHOOL LEVELS");
    sh.widths = [6, 28, 44, 20, 8, 8, 8];
    fixed(sh, 2, ["SN", "METRO./MUN./DISTRICTS", "NAME OF SCHOOL"]); head(sh, 1, 4, "LEVELS FOUND THE SCHOOL", 1, 7);
    ["CIRCUITS", "KG", "PRI", "JHS"].forEach((l, i) => sh.set(2, 4 + i, { v: l, s: H }));
    schools.forEach((v, i) => {
      const r = 3 + i;
      sh.set(r, 1, { v: i + 1, s: DC }); sh.set(r, 2, { v: DIST, s: D }); sh.set(r, 3, { v: v.school.name, s: D }); sh.set(r, 4, { v: v.circuit, s: D });
      (["kg", "pri", "jhs"] as const).forEach((l, k) => sh.set(r, 5 + k, { v: v.levels[l] ? "Yes" : "No", s: DC }));
    });
    sh.freeze = [2, 0];
    sheets.push(sh);
  }

  /* 3 ---- SCHOOL HEAD */
  {
    const sh = new Sheet("SCHOOL HEAD");
    const labels = ["S/N", "METRO./MUN./DISTRICTS", "SCHOOL EMIS CODE", "NAME OF SCHOOL", "NAME OF HEADTEACHER", "STAFF ID ", "SEX", "DATE OF BIRTH", "GHANA CARD NUMBER", "DATE ASSIGNED AS HEAD", "1ST APPOINTMENT DATE", "CURRENT RANK", "DATE PROMOTED TO CURRENT RANK/POSITION", "NUMBER OF YEARS AT CURRENT RANK/POSITION", "PROFESSIONAL QUALIFICATION", "ACADEMIC QUALIFICATION", "NUMBER OF YEARS AT CURRENT STATION"];
    sh.widths = [6, 24, 14, 36, 30, 12, 9, 13, 20, 14, 14, 20, 16, 14, 22, 22, 14, 14, 28];
    fixed(sh, 2, labels); head(sh, 1, 18, "CONTACT", 1, 19); sh.set(2, 18, { v: "PHONE", s: H }); sh.set(2, 19, { v: "EMAIL", s: H });
    sh.heights.set(1, 48);
    schools.forEach((v, i) => {
      const r = 3 + i;
      const h = o.staff.find((s) => s.school_id === v.school.id && s.type_of_teacher === "HEADTEACHER");
      const row: (string | number)[] = [i + 1, DIST, v.ret!.emis_code ?? "", v.school.name, h?.name ?? v.ret!.head_name ?? "", numIf(h?.staff_id), h?.sex ?? "", fmtD(h?.dob), h?.ghana_card ?? "",
        fmtD(h?.date_assigned_head), fmtD(h?.first_appointment), h?.current_rank ?? "", fmtD(h?.effective_date), yearsSince(h?.effective_date), h?.highest_professional ?? "", h?.highest_academic ?? "",
        yearsSince(h?.date_posted), h?.contact ?? v.ret!.head_phone ?? "", h?.email ?? v.ret!.school_email ?? ""];
      row.forEach((val, k) => sh.set(r, k + 1, { v: typeof val === "string" && /^\d{9,}$/.test(val) && k === 2 ? Number(val) : val, s: k === 0 || k === 6 ? DC : D }));
    });
    sh.freeze = [2, 4];
    sheets.push(sh);
  }

  /* 4 ---- ENROLMENT BY CLASS */
  {
    const sh = new Sheet("ENROLMENT BY CLASS");
    sh.widths = [6, 24, 14, 38, 16, 9, ...Array(24).fill(6.5)];
    fixed(sh, 2, ["S/N", "METRO./MUN./DISTRICTS", "SCHOOL EMIS CODE", "NAME OF SCHOOL", "CIRCUIT", "STREAMS"]);
    const groups = ["KG1", "KG2", "KG TOTAL", "PRI 1", "PRI 2", "PRI 3", "PRI 4", "PRI 5", "PRI 6", "PRI TOTAL", "JHS 1", "JHS 2", "JHS 3", "JHS TOTAL", "GRAND TOTAL"];
    groups.forEach((g, i) => { head(sh, 1, 7 + i * 2, g, 1, 8 + i * 2); sh.set(2, 7 + i * 2, { v: "M", s: H }); sh.set(2, 8 + i * 2, { v: "F", s: H }); });
    const keys = ["kg1", "kg2", null, "b1", "b2", "b3", "b4", "b5", "b6", null, "j1", "j2", "j3", null, null];
    schools.forEach((v, i) => {
      const r = 3 + i; const n = v.ret!.n;
      sh.set(r, 1, { v: i + 1, s: DC }); sh.set(r, 2, { v: DIST, s: D }); sh.set(r, 3, { v: Number(v.ret!.emis_code) || (v.ret!.emis_code ?? ""), s: D });
      sh.set(r, 4, { v: v.school.name, s: D }); sh.set(r, 5, { v: v.circuit, s: D }); sh.set(r, 6, { v: v.streams, s: DC });
      keys.forEach((k, gi) => {
        const col = 7 + gi * 2;
        if (k) { sh.set(r, col, { v: n[`${k}_b`] ?? 0, s: DC }); sh.set(r, col + 1, { v: n[`${k}_g`] ?? 0, s: DC }); }
      });
      const F = (_col: number, parts: number[], sx: 0 | 1) => ({ f: `SUM(${parts.map((p) => `${colName(p + sx)}${r}`).join(",")})`, s: TOT });
      sh.set(r, 11, F(11, [7, 9], 0)); sh.set(r, 12, F(11, [7, 9], 1));
      sh.set(r, 25, F(25, [13, 15, 17, 19, 21, 23], 0)); sh.set(r, 26, F(25, [13, 15, 17, 19, 21, 23], 1));
      sh.set(r, 33, F(33, [27, 29, 31], 0)); sh.set(r, 34, F(33, [27, 29, 31], 1));
      sh.set(r, 35, F(35, [11, 25, 33], 0)); sh.set(r, 36, F(35, [11, 25, 33], 1));
    });
    sh.freeze = [2, 4];
    sheets.push(sh);
  }

  /* 5 ---- TEACHING STAFF BY CLASS */
  {
    const sh = new Sheet("TEACHING STAFF BY CLASS");
    sh.widths = [6, 24, 14, 38, 16, ...Array(48).fill(5.5)];
    fixed(sh, 3, ["S/N", "METRO./MUN./DISTRICTS", "SCHOOL EMIS CODE", "NAME OF SCHOOL", "CIRCUIT"]);
    const groups = ["KG1", "KG2", "KG TOTALS", "PRI 1", "PRI 2", "PRI 3", "PRI 4", "PRI 5", "PRI 6", "PRI TOTALS", "JHS TOTALS", "GRAND TOTALS"];
    groups.forEach((g, gi) => {
      const c0 = 6 + gi * 4;
      head(sh, 1, c0, g, 1, c0 + 3);
      head(sh, 2, c0, "PROF", 2, c0 + 1); head(sh, 2, c0 + 2, "NON-PROF", 2, c0 + 3);
      ["M", "F", "M", "F"].forEach((x, k) => sh.set(3, c0 + k, { v: x, s: H }));
    });
    const inputGroups: [number, string][] = [[0, "kg1"], [1, "kg2"], [3, "b1"], [4, "b2"], [5, "b3"], [6, "b4"], [7, "b5"], [8, "b6"], [10, "jhs"]];
    schools.forEach((v, i) => {
      const r = 4 + i; const n = v.ret!.n;
      sh.set(r, 1, { v: i + 1, s: DC }); sh.set(r, 2, { v: DIST, s: D }); sh.set(r, 3, { v: Number(v.ret!.emis_code) || (v.ret!.emis_code ?? ""), s: D });
      sh.set(r, 4, { v: v.school.name, s: D }); sh.set(r, 5, { v: v.circuit, s: D });
      inputGroups.forEach(([gi, key]) => {
        const c0 = 6 + gi * 4;
        (["tp_m", "tp_f", "tn_m", "tn_f"] as const).forEach((k, x) => { const [a, sx] = k.split("_"); sh.set(r, c0 + x, { v: n[`${a}_${key}_${sx}`] ?? 0, s: DC }); });
      });
      const sumF = (gi: number, parts: number[]) => { for (let x = 0; x < 4; x++) sh.set(r, 6 + gi * 4 + x, { f: `SUM(${parts.map((p) => `${colName(6 + p * 4 + x)}${r}`).join(",")})`, s: TOT }); };
      sumF(2, [0, 1]); sumF(9, [3, 4, 5, 6, 7, 8]); sumF(11, [2, 9, 10]);
    });
    sh.freeze = [3, 4];
    sheets.push(sh);
  }

  /* 6 ---- SCHOOL STAFF BY RANK (baseline figures until a school's own teachers send records) */
  {
    const sh = new Sheet("SCHOOL STAFF BY RANK");
    sh.widths = [6, 24, 40, ...Array(32).fill(7)];
    sh.merge(1, 1, 1, 35, { v: "SCHOOL STAFF POPULATION SUMMARY", s: { ...H, sz: 12 } });
    head(sh, 2, 1, "S/N", 4, 1); head(sh, 2, 2, "METRO./MUN./DISTRICTS", 4, 2); head(sh, 2, 3, "NAME OF SCHOOL", 4, 3); head(sh, 2, 4, "RANK", 2, 35);
    RSC_RANKS.forEach((rk, i) => { head(sh, 3, 4 + i * 2, rk, 3, 5 + i * 2); sh.set(4, 4 + i * 2, { v: "M", s: H }); sh.set(4, 5 + i * 2, { v: "F", s: H }); });
    sh.heights.set(3, 44);
    const by = schoolRankCounts(o.staff, o.baseline);
    schools.forEach((v, i) => {
      const r = 5 + i; const a = by.get(v.school.id) ?? Array(32).fill(0);
      sh.set(r, 1, { v: i + 1, s: DC }); sh.set(r, 2, { v: DIST, s: D }); sh.set(r, 3, { v: v.school.name, s: D });
      a.forEach((x: number, k: number) => sh.set(r, 4 + k, { v: x, s: DC }));
    });
    sh.freeze = [4, 3];
    sheets.push(sh);
  }

  /* 7 ---- INDISCIPLINE */
  {
    const sh = new Sheet("INDISCIPLINE IN SCHOOLS");
    sh.widths = [6, 24, 40, 22, 22, 22, 22, 30, 30, 30];
    sh.merge(1, 1, 1, 10, { v: "INDISCIPLINE INCIDENCE IN SCHOOLS", s: { ...H, sz: 12 } });
    head(sh, 2, 1, "S/N", 3, 1); head(sh, 2, 2, "METRO./MUN./DISTRICTS", 3, 2); head(sh, 2, 3, "NAME OF SCHOOL", 3, 3);
    head(sh, 2, 4, "EXAMPLE OR TYPE RECORDED", 2, 7); head(sh, 2, 8, "MITIGATING FACTORS/SUGGESTED SOLUTION", 2, 10);
    ["ONE", "TWO", "THREE", "FOUR", "SCHOOL HEAD/TEACHERS", "COMMUNITY", "DISTRICT OFFICE"].forEach((l, i) => sh.set(3, 4 + i, { v: l, s: H }));
    schools.forEach((v, i) => {
      const r = 4 + i; const x = v.ret!.x ?? {};
      sh.set(r, 1, { v: i + 1, s: DC }); sh.set(r, 2, { v: DIST, s: D }); sh.set(r, 3, { v: v.school.name, s: D });
      ["ind1", "ind2", "ind3", "ind4"].forEach((k, c) => sh.set(r, 4 + c, { v: x[k] ?? "", s: { ...D, wrap: true } }));
      ["sol_head", "sol_community", "sol_district"].forEach((k, c) => sh.set(r, 8 + c, { v: x[k] ?? "N/A", s: { ...D, wrap: true } }));
    });
    sh.freeze = [3, 3];
    sheets.push(sh);
  }

  /* 8 ---- DISTRICT DIRECTOR */
  {
    const sh = new Sheet("DISTRICT DIRECTOR");
    const labels = ["SN", "METRO./MUN./DISTRICTS", "DIRECTOR'S FULL NAME", "STAFF ID", "SEX", "DATE OF BIRTH", "SSNIT NUMBER", "GHANA CARD NUMBER", "PROFESSIONAL QUALIFICATION", "ACADEMIC QUALIFICATION", "PHONE NUMBER", "DATE PROMOTED TO CURRENT RANK/POSITION", "CURRENT RANK", "NUMBER OF YEARS AT CURRENT RANK/POSITION", "NUMBER OF YEARS AT CURRENT STATION"];
    sh.widths = [6, 30, 28, 12, 10, 14, 16, 20, 22, 22, 15, 18, 18, 16, 16];
    labels.forEach((l, i) => sh.set(1, i + 1, { v: l, s: H }));
    sh.heights.set(1, 52);
    const d = o.staff.find((s) => s.level_taught === "DEO" && /DIRECTOR/.test(s.current_rank ?? "") && !/DEPUTY|ASSISTANT/.test(s.current_rank ?? "")) ?? null;
    const row = [1, `${DIST} DISTRICT`, d?.name ?? "", numIf(d?.staff_id), d?.sex ?? "", fmtD(d?.dob), d?.ssf_number ?? "", d?.ghana_card ?? "", d?.highest_professional ?? "", d?.highest_academic ?? "", d?.contact ?? "", fmtD(d?.effective_date), d?.current_rank ?? "", yearsSince(d?.effective_date), yearsSince(d?.date_posted)];
    row.forEach((val, i) => sh.set(2, i + 1, { v: val, s: D }));
    sheets.push(sh);
  }

  /* 9 ---- OFFICE STAFF SUMMARY */
  {
    const sh = new Sheet("OFFICE STAFF SUMMARY");
    sh.widths = [16, 38, 10, 10, 10];
    sh.merge(1, 1, 1, 5, { v: "OFFICE STAFF POPULATION", s: { ...H, sz: 12 } });
    ["CATEGORY", "RANK", "MALE", "FEMALE", "TOTAL"].forEach((l, i) => sh.set(2, i + 1, { v: l, s: H }));
    const cnt = OFFICE_ROWS.map(() => [0, 0]);
    let unmatched = 0;
    const director = o.staff.find((s) => s.level_taught === "DEO" && /DIRECTOR/.test(s.current_rank ?? "") && !/DEPUTY|ASSISTANT/.test(s.current_rank ?? ""));
    if (o.baseline && officeIsBaseline(o.staff.filter((s) => s !== director))) {
      OFFICE_ROWS.forEach((row, i) => { const b = o.baseline!.office[row.label]; if (b && !row.header) cnt[i] = [b[0] ?? 0, b[1] ?? 0]; });
    } else {
      o.staff.filter((s) => s.level_taught === "DEO" && s !== director).forEach((s) => {
        const i = officeRowIndex(s.current_rank, s.professional_status === "PROFESSIONAL");
        if (i < 0) unmatched++; else cnt[i][s.sex === "MALE" ? 0 : 1]++;
      });
    }
    OFFICE_ROWS.forEach((row, i) => {
      const r = 3 + i;
      sh.set(r, 2, { v: row.label, s: row.header ? { ...D, b: true, fill: "#F2F2F2" } : D });
      sh.set(r, 3, { v: cnt[i][0], s: DC }); sh.set(r, 4, { v: cnt[i][1], s: DC }); sh.set(r, 5, { f: `SUM(C${r}:D${r})`, s: TOT });
    });
    const first = OFFICE_ROWS.findIndex((x) => x.cat === "NON-TEACHING");
    sh.merge(3, 1, 2 + first, 1, { v: "TEACHING", s: { ...H } });
    sh.merge(3 + first, 1, 2 + OFFICE_ROWS.length, 1, { v: "NON-TEACHING", s: { ...H } });
    const tr = 3 + OFFICE_ROWS.length;
    sh.set(tr, 1, { v: "TOTAL", s: TOT }); sh.set(tr, 2, { v: "", s: TOT });
    ["C", "D", "E"].forEach((c, i) => sh.set(tr, 3 + i, { f: `SUM(${c}3:${c}${tr - 1})`, s: TOT }));
    if (unmatched) sh.set(tr + 2, 2, { v: `${unmatched} office staff record(s) have a rank that is not in this list and are not counted above.`, s: { i: true, sz: 10 } });
    sh.freeze = [2, 0];
    sheets.push(sh);
  }

  downloadBook(`RSC-Basic-Baseline-${o.district.replace(/\s+/g, "-")}-${o.period.replace("/", "-")}.xlsx`, sheets);
}

/* ============================================================ GSFP data sheet */
export function downloadGsfpWorkbook(o: ExportOpts & { region?: string }) {
  const rows = sortViews(o.views.filter((v) => v.ret && v.status === "public" && (v.levels.kg || v.levels.pri)));
  const sh = new Sheet(o.district.replace(/[\\/?*[\]:]/g, " ").slice(0, 31));
  sh.widths = [5, 12, 21.7, 34.4, 12, 34.6, ...Array(16).fill(6), 9];
  const Y: St = { ...D, fill: "#FFF2CC", h: "center" };
  const bold = (sz: number): St => ({ b: true, sz, h: "left" });
  sh.merge(1, 1, 1, 23, { v: "ALL PUBLIC KINDERGARTEN & PRIMARY SCHOOL DATA (2025-2026)".replace("2025-2026", o.period.replace("/", "-")), s: { ...bold(14), h: "center" } });
  sh.merge(2, 1, 2, 23, { v: "GHANA SCHOOL FEEDING PROGRAMME (GSFP)", s: { ...bold(11), h: "center" } });
  sh.merge(3, 1, 3, 23, { v: "ALL PUBLIC KINDERGARTEN (KG) AND PRIMARY SCHOOLS DATA (beneficiary and non-beneficiary GSFP schools)", s: { ...bold(11), h: "center" } });
  sh.set(4, 1, { v: `Generated from the EduLink GH district EMIS on ${fmtD(new Date().toISOString())}. Yellow cells are the school returns; the Grand Total calculates automatically.`, s: { sz: 9, i: true } });
  ["#", "REGION", "NAME OF DISTRICT", "NAME OF SCHOOL", "EMIS CODE", "COMMUNITY"].forEach((l, i) => head(sh, 5, i + 1, l, 6, i + 1, { ...H, sz: 9 }));
  head(sh, 5, 7, "ENROLMENT", 5, 23, { ...H, sz: 9 });
  const cols = ["KG1", "KG2", "B1", "B2", "B3", "B4", "B5", "B6"];
  cols.forEach((c, i) => { sh.set(6, 7 + i * 2, { v: `${c} BOYS`, s: { ...H, sz: 9 } }); sh.set(6, 8 + i * 2, { v: `${c} GIRLS`, s: { ...H, sz: 9 } }); });
  sh.set(6, 23, { v: "GRAND TOTAL", s: { ...H, sz: 9 } });
  sh.heights.set(6, 48);
  const keys = ["kg1", "kg2", "b1", "b2", "b3", "b4", "b5", "b6"];
  rows.forEach((v, i) => {
    const r = 7 + i; const n = v.ret!.n;
    sh.set(r, 1, { v: i + 1, s: DC }); sh.set(r, 2, { v: o.region ?? "Western", s: D }); sh.set(r, 3, { v: o.district, s: D }); sh.set(r, 4, { v: v.school.name, s: D });
    sh.set(r, 5, { v: Number(v.ret!.emis_code) || (v.ret!.emis_code ?? ""), s: D }); sh.set(r, 6, { v: v.community, s: D });
    keys.forEach((k, ci) => { sh.set(r, 7 + ci * 2, { v: n[`${k}_b`] ?? 0, s: Y }); sh.set(r, 8 + ci * 2, { v: n[`${k}_g`] ?? 0, s: Y }); });
    sh.set(r, 23, { f: `IF(COUNT(G${r}:V${r})=0,"",SUM(G${r}:V${r}))`, s: { ...TOT } });
  });
  const tr = 7 + rows.length;
  sh.merge(tr, 1, tr, 6, { v: "DISTRICT TOTAL", s: { ...TOT, h: "left" } });
  for (let c = 7; c <= 23; c++) sh.set(tr, c, { f: `SUM(${colName(c)}7:${colName(c)}${tr - 1})`, s: TOT });
  sh.freeze = [6, 4];
  downloadBook(`GSFP-KG-Primary-Schools-Data-${o.district.replace(/\s+/g, "-")}-${o.period.replace("/", "-")}.xlsx`, [sh]);
}

/* ============================================================ Enrolment by age (RSC census form, section 9) */
export function downloadAgeWorkbook(o: ExportOpts) {
  const schools = schoolsFor(o, () => true);
  const SH: St = { ...D, fill: "#BFBFBF" };
  const sheets: Sheet[] = [];

  /* district grid, laid out like the printed form */
  {
    const sh = new Sheet("ENROLMENT BY AGE");
    sh.widths = [18, ...Array(AGE_CLASSES.length * 2).fill(7)];
    sh.merge(1, 1, 1, 1 + AGE_CLASSES.length * 2, { v: `ENROLMENT BY GRADE, BY SEX AND BY AGE - ${o.district.toUpperCase()} - ${o.period} (${schools.length} school returns, ${o.status === "all" ? "all schools" : o.status + " schools"})`, s: { b: true, sz: 12, h: "left" } });
    sh.merge(2, 1, 3, 1, { v: "Grade / Age", s: H });
    AGE_CLASSES.forEach((c, i) => {
      sh.merge(2, 2 + i * 2, 2, 3 + i * 2, { v: c.label, s: H });
      sh.set(3, 2 + i * 2, { v: "Boys", s: H }); sh.set(3, 3 + i * 2, { v: "Girls", s: H });
    });
    AGE_ROWS.forEach((a, ri) => {
      const r = 4 + ri;
      sh.set(r, 1, { v: ageLabel(a), s: D });
      AGE_CLASSES.forEach((c, i) => {
        const open = a >= c.lo && a <= c.hi;
        (["b", "g"] as const).forEach((sx, k) => {
          const tot = schools.reduce((acc, v) => acc + (v.ret!.n[ageKey(c.key, a, sx)] ?? 0), 0);
          sh.set(r, 2 + i * 2 + k, open || tot > 0 ? { v: tot, s: DC } : { v: "", s: SH });
        });
      });
    });
    const tr = 4 + AGE_ROWS.length;
    sh.set(tr, 1, { v: "Total", s: TOT });
    for (let c = 2; c <= 1 + AGE_CLASSES.length * 2; c++) sh.set(tr, c, { f: `SUM(${colName(c)}4:${colName(c)}${tr - 1})`, s: TOT });
    sh.freeze = [3, 1];
    sheets.push(sh);
  }

  /* age profile by level: below / within / above the official age */
  {
    const sh = new Sheet("AGE PROFILE");
    sh.widths = [22, 14, 14, 14, 14, 14, 14, 14];
    sh.merge(1, 1, 1, 8, { v: `AGE PROFILE BY LEVEL - ${o.district.toUpperCase()} - ${o.period}. Official ages: KG 4-5, Primary 6-11, JHS 12-14.`, s: { b: true, sz: 11, h: "left" } });
    ["Level", "Learners with age recorded", "Below official age", "Within official age", "Above official age", "% below", "% within", "% above"].forEach((l, i) => sh.set(2, 1 + i, { v: l, s: H }));
    sh.heights.set(2, 42);
    (["kg", "pri", "jhs"] as Level[]).forEach((lv, i) => {
      const r = 3 + i;
      const sum = (k: "total" | "under" | "official" | "over") => schools.reduce((acc, v) => acc + v.ages[lv][k], 0);
      sh.set(r, 1, { v: `${LEVELS.find((l) => l.key === lv)!.label} (${OFFICIAL_AGE[lv]![0]}-${OFFICIAL_AGE[lv]![1]})`, s: D });
      sh.set(r, 2, { v: sum("total"), s: DC }); sh.set(r, 3, { v: sum("under"), s: DC }); sh.set(r, 4, { v: sum("official"), s: DC }); sh.set(r, 5, { v: sum("over"), s: DC });
      [3, 4, 5].forEach((c, k) => sh.set(r, 6 + k, { f: `IF($B${r}=0,0,ROUND(${colName(c)}${r}/$B${r}*100,1))`, s: DC }));
    });
    sheets.push(sh);
  }

  /* one row per school, class and age (only cells with learners) */
  {
    const sh = new Sheet("BY SCHOOL");
    sh.widths = [5, 36, 18, 10, 12, 16, 8, 8, 8];
    ["#", "School", "Circuit", "Status", "EMIS code", "Class", "Age", "Boys", "Girls"].forEach((l, i) => sh.set(1, 1 + i, { v: l, s: H }));
    let r = 2, n = 0;
    schools.forEach((v) => AGE_CLASSES.forEach((c) => AGE_ROWS.forEach((a) => {
      const b = v.ret!.n[ageKey(c.key, a, "b")] ?? 0, g = v.ret!.n[ageKey(c.key, a, "g")] ?? 0;
      if (!b && !g) return;
      n++;
      sh.set(r, 1, { v: n, s: DC }); sh.set(r, 2, { v: v.school.name, s: D }); sh.set(r, 3, { v: v.circuit, s: D }); sh.set(r, 4, { v: v.status.toUpperCase(), s: DC });
      sh.set(r, 5, { v: numIf(v.ret!.emis_code), s: DC }); sh.set(r, 6, { v: c.label, s: D }); sh.set(r, 7, { v: a, s: DC }); sh.set(r, 8, { v: b, s: DC }); sh.set(r, 9, { v: g, s: DC });
      r++;
    })));
    sh.freeze = [1, 0];
    sheets.push(sh);
  }
  /* senior high schools: the district SHS census template */
  const shsSchools = schools.filter((v) => Object.keys(v.ret!.n).some((k) => k.startsWith("sa_")) || v.ret!.x?.shs === "YES");
  if (shsSchools.length) {
    const sh = new Sheet("SHS ENROLMENT BY AGE");
    const sum = (k: string) => shsSchools.reduce((a, v) => a + (v.ret!.n[k] ?? 0), 0);
    sh.widths = [44, ...Array(8).fill(8)];
    sh.merge(1, 1, 1, 9, { v: `SENIOR HIGH SCHOOLS - ENROLMENT BY AGE AND SEX - ${o.district.toUpperCase()} - ${o.period} (${shsSchools.length} school(s))`, s: { b: true, sz: 12, h: "left" } });
    sh.merge(2, 1, 3, 1, { v: "8. Age", s: H });
    [...SHS_GRADES, { key: "t", label: "Total" }].forEach((g, i) => { sh.merge(2, 2 + i * 2, 2, 3 + i * 2, { v: g.label, s: H }); sh.set(3, 2 + i * 2, { v: "M", s: H }); sh.set(3, 3 + i * 2, { v: "F", s: H }); });
    SHS_AGES.forEach((a, ri) => {
      const r = 4 + ri;
      sh.set(r, 1, { v: shsAgeLabel(a), s: D });
      SHS_GRADES.forEach((g, i) => { sh.set(r, 2 + i * 2, { v: sum(shsAgeKey(g.key, a, "b")), s: DC }); sh.set(r, 3 + i * 2, { v: sum(shsAgeKey(g.key, a, "g")), s: DC }); });
      sh.set(r, 8, { f: `B${r}+D${r}+F${r}`, s: TOT }); sh.set(r, 9, { f: `C${r}+E${r}+G${r}`, s: TOT });
    });
    let r = 4 + SHS_AGES.length;
    sh.set(r, 1, { v: "Total", s: TOT });
    for (let c = 2; c <= 9; c++) sh.set(r, c, { f: `SUM(${colName(c)}4:${colName(c)}${r - 1})`, s: TOT });
    r += 2;
    sh.merge(r, 1, r + 1, 1, { v: "Enrolment by programme", s: H });
    [...SHS_GRADES, { key: "t", label: "Total" }].forEach((g, i) => { sh.merge(r, 2 + i * 2, r, 3 + i * 2, { v: g.label, s: H }); sh.set(r + 1, 2 + i * 2, { v: "M", s: H }); sh.set(r + 1, 3 + i * 2, { v: "F", s: H }); });
    SHS_PROGRAMMES.forEach((p, pi) => {
      const rr = r + 2 + pi;
      sh.set(rr, 1, { v: p.label, s: D });
      SHS_GRADES.forEach((g, i) => { sh.set(rr, 2 + i * 2, { v: sum(progKey(p.key, g.key, "b")), s: DC }); sh.set(rr, 3 + i * 2, { v: sum(progKey(p.key, g.key, "g")), s: DC }); });
      sh.set(rr, 8, { f: `B${rr}+D${rr}+F${rr}`, s: TOT }); sh.set(rr, 9, { f: `C${rr}+E${rr}+G${rr}`, s: TOT });
    });
    r += 2 + SHS_PROGRAMMES.length;
    r += 1;
    sh.set(r, 1, { v: "8.3 Tracks (Form 1 and 2)", s: H }); ["Day M", "Day F", "Boarding M", "Boarding F"].forEach((l, i) => sh.set(r, 2 + i, { v: l, s: H }));
    sh.heights.set(r, 30);
    (["green", "gold"] as const).forEach((t, i) => {
      sh.set(r + 1 + i, 1, { v: t === "green" ? "Green Track" : "Gold Track", s: D });
      ["day_b", "day_g", "brd_b", "brd_g"].forEach((k, c) => sh.set(r + 1 + i, 2 + c, { v: sum(`trk_${t}_${k}`), s: DC }));
    });
    r += 4;
    sh.set(r, 1, { v: "8.4 Day and boarding (Forms 1-3)", s: H }); sh.set(r, 2, { v: "M", s: H }); sh.set(r, 3, { v: "F", s: H });
    sh.set(r + 1, 1, { v: "Day", s: D }); sh.set(r + 1, 2, { v: sum("dayb_b"), s: DC }); sh.set(r + 1, 3, { v: sum("dayb_g"), s: DC });
    sh.set(r + 2, 1, { v: "Boarding", s: D }); sh.set(r + 2, 2, { v: sum("brd_b"), s: DC }); sh.set(r + 2, 3, { v: sum("brd_g"), s: DC });
    r += 4;
    sh.merge(r, 1, r + 1, 1, { v: "9. Students' attendance and movement", s: H });
    [...SHS_GRADES, { key: "t", label: "Total" }].forEach((g, i) => { sh.merge(r, 2 + i * 2, r, 3 + i * 2, { v: g.label, s: H }); sh.set(r + 1, 2 + i * 2, { v: "M", s: H }); sh.set(r + 1, 3 + i * 2, { v: "F", s: H }); });
    SHS_MOVES.forEach((m, mi) => {
      const rr = r + 2 + mi;
      sh.set(rr, 1, { v: m.label, s: { ...D, wrap: true } });
      SHS_GRADES.forEach((g, i) => { sh.set(rr, 2 + i * 2, { v: sum(`mv_${m.key}_${g.key}_b`), s: DC }); sh.set(rr, 3 + i * 2, { v: sum(`mv_${m.key}_${g.key}_g`), s: DC }); });
      sh.set(rr, 8, { f: `B${rr}+D${rr}+F${rr}`, s: TOT }); sh.set(rr, 9, { f: `C${rr}+E${rr}+G${rr}`, s: TOT });
      sh.heights.set(rr, 30);
    });
    r += 2 + SHS_MOVES.length + 1;
    sh.set(r, 1, { v: "9.4 Girls who got pregnant last year", s: D }); SHS_GRADES.forEach((g, i) => { sh.set(r - 0, 2 + i, { v: sum(`preg_${g.key}`), s: DC }); });
    sh.set(r + 1, 1, { v: "9.5 Teen mothers who came back to school", s: D }); SHS_GRADES.forEach((g, i) => { sh.set(r + 1, 2 + i, { v: sum(`pregret_${g.key}`), s: DC }); });
    sh.set(r + 3, 1, { v: "9.7 Teachers", s: H }); sh.set(r + 3, 2, { v: "M", s: H }); sh.set(r + 3, 3, { v: "F", s: H });
    [["ict_teach", "a. Teaching basic computer skills or computing"], ["ict_use", "b. Using ICT tools to teach"], ["ict_trained", "c. Trained to teach basic computer skills"]].forEach(([k, l], i) => {
      sh.set(r + 4 + i, 1, { v: l, s: D }); sh.set(r + 4 + i, 2, { v: sum(`${k}_m`), s: DC }); sh.set(r + 4 + i, 3, { v: sum(`${k}_f`), s: DC });
    });
    sh.freeze = [3, 1];
    sheets.push(sh);
  }
  downloadBook(`Enrolment-by-age-${o.district.replace(/\s+/g, "-")}-${o.period.replace("/", "-")}.xlsx`, sheets);
}
