import { AGE_CLASSES, AGE_ROWS, CIRCUITS, CLASSES, LEVELS, NATIONAL_PTR, OFFICIAL_AGE, RSC_RANKS, ageKey, ageOn, enrol, hasAges, pct, rscRankIndex, teachers, teachersBy, type EmisSchool, type Level, type Nums, type SchoolReturn, type StaffRow } from "./emisModel";

export interface Seats { hex: number; dual: number; mono: number }
export const DEFAULT_SEATS: Seats = { hex: 6, dual: 2, mono: 1 };

export interface SchoolView {
  school: EmisSchool;
  ret: SchoolReturn | null;
  circuit: string;
  boys: number; girls: number; total: number;
  byLevel: Record<Level, { b: number; g: number }>;
  teachersAll: number; trained: number;
  staffSent: number;
  status: "public" | "private";
  nur: { b: number; g: number };
  cta: { m: number; f: number }; nss: { m: number; f: number };
  rooms: { kg: number; pri: number; jhs: number };
  streams: number; community: string; gsfp: boolean; hasEmail: boolean;
  /** levels the school actually runs (learners or teachers reported) */
  levels: Record<Level, boolean>;
  tl: Record<Level, { m: number; f: number; prof: number; non: number }>;
  /** learners by age against the official age range (only when the school filled the age form) */
  hasAges: boolean;
  ages: Record<Level, AgeBand>;
}

export interface AgeBand { total: number; under: number; official: number; over: number }
const emptyBand = (): AgeBand => ({ total: 0, under: 0, official: 0, over: 0 });
/** Learners per level split into below / within / above the official age range. */
export function ageBands(n: Nums): Record<Level, AgeBand> {
  const out: Record<Level, AgeBand> = { kg: emptyBand(), pri: emptyBand(), jhs: emptyBand(), shs: emptyBand() };
  AGE_CLASSES.forEach((c) => {
    if (c.level === "nur") return;
    const off = OFFICIAL_AGE[c.level];
    if (!off) return;
    AGE_ROWS.forEach((a) => {
      const k = (n[ageKey(c.key, a, "b")] ?? 0) + (n[ageKey(c.key, a, "g")] ?? 0);
      if (!k) return;
      const x = out[c.level as Level];
      x.total += k;
      if (a < off[0]) x.under += k; else if (a > off[1]) x.over += k; else x.official += k;
    });
  });
  return out;
}
/** District-wide grid: age -> class -> boys / girls. */
export function ageGrid(views: SchoolView[]) {
  const g: Record<string, { b: number; g: number }> = {};
  views.forEach((v) => {
    if (!v.ret) return;
    AGE_CLASSES.forEach((c) => AGE_ROWS.forEach((a) => {
      const b = v.ret!.n[ageKey(c.key, a, "b")] ?? 0, gg = v.ret!.n[ageKey(c.key, a, "g")] ?? 0;
      if (!b && !gg) return;
      const k = `${c.key}_${a}`;
      (g[k] ??= { b: 0, g: 0 });
      g[k].b += b; g[k].g += gg;
    }));
  });
  return g;
}

export function buildViews(schools: EmisSchool[], returns: SchoolReturn[], staff: StaffRow[]): SchoolView[] {
  const byRet = new Map(returns.map((r) => [r.school_id, r]));
  const staffBySchool = new Map<string, number>();
  const staffCircuit = new Map<string, string>();
  staff.forEach((s) => {
    if (s.school_id) {
      staffBySchool.set(s.school_id, (staffBySchool.get(s.school_id) ?? 0) + 1);
      if (s.circuit && !staffCircuit.has(s.school_id)) staffCircuit.set(s.school_id, s.circuit);
    }
  });
  return schools.filter((s) => !/^DISTRICT EDUCATION OFFICE/i.test(s.name) && (s.active !== false || byRet.has(s.id))).map((school) => {
    const ret = byRet.get(school.id) ?? null;
    const n: Nums = ret?.n ?? {};
    const byLevel = {} as SchoolView["byLevel"];
    const tl = {} as SchoolView["tl"];
    const levels = {} as SchoolView["levels"];
    let boys = 0, girls = 0, all = 0, trained = 0;
    LEVELS.forEach((l) => {
      const b = enrol(n, l.key, "b"), g = enrol(n, l.key, "g");
      byLevel[l.key] = { b, g };
      boys += b; girls += g;
      all += teachers(n, l.key); trained += teachers(n, l.key, true);
      tl[l.key] = { m: teachersBy(n, l.key, undefined, "m"), f: teachersBy(n, l.key, undefined, "f"), prof: teachersBy(n, l.key, true), non: teachersBy(n, l.key, false) };
      levels[l.key] = b + g > 0 || tl[l.key].m + tl[l.key].f > 0;
    });
    const status = ((ret?.status ?? school.status) === "private" ? "private" : "public") as "public" | "private";
    return {
      status, nur: { b: n.nur_b ?? 0, g: n.nur_g ?? 0 }, cta: { m: n.cta_m ?? 0, f: n.cta_f ?? 0 }, nss: { m: n.nss_m ?? 0, f: n.nss_f ?? 0 },
      rooms: { kg: n.room_kg ?? 0, pri: n.room_pri ?? 0, jhs: n.room_jhs ?? 0 }, streams: Math.max(1, n.streams ?? 1),
      community: ret?.x?.community ?? "", gsfp: (ret?.x?.gsfp ?? "") === "YES", hasEmail: !!ret?.school_email, levels, tl, hasAges: hasAges(n), ages: ageBands(n),
      school, ret, circuit: ret?.circuit ?? staffCircuit.get(school.id) ?? "NOT KNOWN YET", boys, girls, total: boys + girls,
      byLevel, teachersAll: all, trained, staffSent: staffBySchool.get(school.id) ?? 0,
    };
  });
}

export interface Group { key: string; schools: number; submitted: number; boys: number; girls: number; byLevel: Record<Level, { b: number; g: number }>; teachers: number; trained: number; staff: number }

export function groupBy(views: SchoolView[], keyOf: (v: SchoolView) => string, order?: string[]): Group[] {
  const m = new Map<string, Group>();
  views.forEach((v) => {
    const k = keyOf(v);
    let g = m.get(k);
    if (!g) {
      g = { key: k, schools: 0, submitted: 0, boys: 0, girls: 0, byLevel: { kg: { b: 0, g: 0 }, pri: { b: 0, g: 0 }, jhs: { b: 0, g: 0 }, shs: { b: 0, g: 0 } }, teachers: 0, trained: 0, staff: 0 };
      m.set(k, g);
    }
    g.schools++;
    if (v.ret) g.submitted++;
    g.boys += v.boys; g.girls += v.girls; g.teachers += v.teachersAll; g.trained += v.trained; g.staff += v.staffSent;
    LEVELS.forEach((l) => { g!.byLevel[l.key].b += v.byLevel[l.key].b; g!.byLevel[l.key].g += v.byLevel[l.key].g; });
  });
  const arr = Array.from(m.values());
  if (order) arr.sort((a, b) => (order.indexOf(a.key) + 99) % 99 - (order.indexOf(b.key) + 99) % 99 || a.key.localeCompare(b.key));
  else arr.sort((a, b) => a.key.localeCompare(b.key));
  return arr;
}
export const byCircuit = (v: SchoolView[]) => groupBy(v, (x) => x.circuit, CIRCUITS);
export const byStatus = (v: SchoolView[]) => groupBy(v, (x) => (x.ret?.status ?? x.school.status).toUpperCase());

/** Gender parity index = girls / boys (1.0 = equal). */
export const gpi = (g: number, b: number) => (b > 0 ? Math.round((g / b) * 100) / 100 : 0);
/** Learners per teacher. */
export const ptr = (learners: number, t: number) => (t > 0 ? Math.round((learners / t) * 10) / 10 : 0);

export interface FacilityRow { view: SchoolView; seatsHave: number; learners: number; seatGap: number; chairsGap: number; tablesGap: number }
export function facilities(views: SchoolView[], seats: Seats): FacilityRow[] {
  return views.filter((v) => v.ret).map((v) => {
    const n = v.ret!.n;
    const kg = v.byLevel.kg.b + v.byLevel.kg.g, pri = v.byLevel.pri.b + v.byLevel.pri.g, up = v.byLevel.jhs.b + v.byLevel.jhs.g + v.byLevel.shs.b + v.byLevel.shs.g;
    const have = (n.desk_hex ?? 0) * seats.hex + (n.desk_dual ?? 0) * seats.dual + (n.desk_mono ?? 0) * seats.mono;
    // seats are matched to the right level: hex -> KG, dual -> primary, mono -> JHS/SHS
    const gap = Math.max(0, kg - (n.desk_hex ?? 0) * seats.hex) + Math.max(0, pri - (n.desk_dual ?? 0) * seats.dual) + Math.max(0, up - (n.desk_mono ?? 0) * seats.mono);
    return {
      view: v, seatsHave: have, learners: kg + pri + up, seatGap: gap,
      chairsGap: Math.max(0, v.teachersAll - (n.chairs ?? 0)), tablesGap: Math.max(0, v.teachersAll - (n.tables ?? 0)),
    };
  });
}

export interface StaffStats {
  total: number; male: number; female: number; professional: number; nonProfessional: number; teaching: number;
  byLevel: Record<string, { m: number; f: number; prof: number }>;
  qualification: Record<string, number>; rank: Record<string, number>;
  ageBands: Record<string, number>; retiring: StaffRow[]; longServing: StaffRow[];
}
export function staffStats(staff: StaffRow[], now = new Date()): StaffStats {
  const s: StaffStats = { total: staff.length, male: 0, female: 0, professional: 0, nonProfessional: 0, teaching: 0, byLevel: {}, qualification: {}, rank: {}, ageBands: { "Under 30": 0, "30-39": 0, "40-49": 0, "50-54": 0, "55 and above": 0, "Not given": 0 }, retiring: [], longServing: [] };
  staff.forEach((x) => {
    if (x.sex === "MALE") s.male++; else if (x.sex === "FEMALE") s.female++;
    if (x.professional_status === "PROFESSIONAL") s.professional++; else s.nonProfessional++;
    if (x.status === "TEACHING") s.teaching++;
    const lv = x.level_taught ?? "NOT GIVEN";
    const b = (s.byLevel[lv] ??= { m: 0, f: 0, prof: 0 });
    if (x.sex === "MALE") b.m++; else b.f++;
    if (x.professional_status === "PROFESSIONAL") b.prof++;
    const q = x.highest_academic ?? "NOT GIVEN"; s.qualification[q] = (s.qualification[q] ?? 0) + 1;
    const r = x.current_rank ?? "NOT GIVEN"; s.rank[r] = (s.rank[r] ?? 0) + 1;
    const a = ageOn(x.dob, now);
    const band = a === null ? "Not given" : a < 30 ? "Under 30" : a < 40 ? "30-39" : a < 50 ? "40-49" : a < 55 ? "50-54" : "55 and above";
    s.ageBands[band]++;
    if (a !== null && a >= 55) s.retiring.push(x);
    if (x.date_posted) {
      const years = (now.getTime() - new Date(x.date_posted).getTime()) / (365.25 * 86400000);
      if (years >= 6) s.longServing.push(x);
    }
  });
  s.retiring.sort((p, q) => (p.dob ?? "").localeCompare(q.dob ?? ""));
  return s;
}
export { pct, CLASSES };

/* ===================================================== district summary (dashboard + presentation) */
export interface LevelAgg { schools: number; b: number; g: number; m: number; f: number; prof: number; non: number }
export interface Agg {
  schools: number; returned: number;
  levels: Record<Level, LevelAgg>;
  nur: { b: number; g: number }; cta: { m: number; f: number }; nss: { m: number; f: number };
  rooms: { kg: number; pri: number; jhs: number };
  desks: { hex: number; dual: number; mono: number; chairs: number; tables: number };
  email: number; gsfp: number;
}
const emptyLevel = (): LevelAgg => ({ schools: 0, b: 0, g: 0, m: 0, f: 0, prof: 0, non: 0 });
export function agg(views: SchoolView[]): Agg {
  const a: Agg = { schools: views.length, returned: 0, levels: { kg: emptyLevel(), pri: emptyLevel(), jhs: emptyLevel(), shs: emptyLevel() }, nur: { b: 0, g: 0 }, cta: { m: 0, f: 0 }, nss: { m: 0, f: 0 }, rooms: { kg: 0, pri: 0, jhs: 0 }, desks: { hex: 0, dual: 0, mono: 0, chairs: 0, tables: 0 }, email: 0, gsfp: 0 };
  views.forEach((v) => {
    if (!v.ret) return;
    a.returned++;
    LEVELS.forEach((l) => {
      const x = a.levels[l.key];
      if (v.levels[l.key]) x.schools++;
      x.b += v.byLevel[l.key].b; x.g += v.byLevel[l.key].g;
      x.m += v.tl[l.key].m; x.f += v.tl[l.key].f; x.prof += v.tl[l.key].prof; x.non += v.tl[l.key].non;
    });
    a.nur.b += v.nur.b; a.nur.g += v.nur.g; a.cta.m += v.cta.m; a.cta.f += v.cta.f; a.nss.m += v.nss.m; a.nss.f += v.nss.f;
    a.rooms.kg += v.rooms.kg; a.rooms.pri += v.rooms.pri; a.rooms.jhs += v.rooms.jhs;
    const n = v.ret.n;
    a.desks.hex += n.desk_hex ?? 0; a.desks.dual += n.desk_dual ?? 0; a.desks.mono += n.desk_mono ?? 0; a.desks.chairs += n.chairs ?? 0; a.desks.tables += n.tables ?? 0;
    if (v.hasEmail) a.email++;
    if (v.gsfp) a.gsfp++;
  });
  return a;
}

/** Teachers needed at one school, per level: national pupil-teacher standard, with one teacher per class as the floor. */
export function teacherNeed(v: SchoolView): Record<Level, { need: number; post: number; gap: number }> {
  const out = {} as Record<Level, { need: number; post: number; gap: number }>;
  const n = v.ret?.n ?? {};
  LEVELS.forEach((l) => {
    const learners = v.byLevel[l.key].b + v.byLevel[l.key].g;
    const classes = CLASSES.filter((c) => c.level === l.key && (n[`${c.key}_b`] ?? 0) + (n[`${c.key}_g`] ?? 0) > 0).length;
    const need = learners > 0 ? Math.max(Math.ceil(learners / NATIONAL_PTR[l.key]), classes * v.streams) : 0;
    const post = v.tl[l.key].m + v.tl[l.key].f;
    out[l.key] = { need, post, gap: need - post };
  });
  return out;
}
export function needSummary(views: SchoolView[]) {
  const t = { kg: { need: 0, post: 0, short: 0, surplus: 0 }, pri: { need: 0, post: 0, short: 0, surplus: 0 }, jhs: { need: 0, post: 0, short: 0, surplus: 0 }, shs: { need: 0, post: 0, short: 0, surplus: 0 } };
  views.filter((v) => v.ret).forEach((v) => {
    const r = teacherNeed(v);
    LEVELS.forEach((l) => { const x = t[l.key]; x.need += r[l.key].need; x.post += r[l.key].post; if (r[l.key].gap > 0) x.short += r[l.key].gap; else x.surplus += -r[l.key].gap; });
  });
  return t;
}

/** Baseline tables loaded from the district's RSC file: staff by rank per school (32 numbers: M,F for each of the 16 ranks) and the office summary. */
export interface BaselineRow { kind: "rank" | "office"; school_id: string | null; data: unknown }
export interface Baseline { rank: Map<string, number[]>; office: Record<string, [number, number]> }
export function toBaseline(rows: BaselineRow[]): Baseline {
  const b: Baseline = { rank: new Map(), office: {} };
  rows.forEach((r) => {
    if (r.kind === "rank" && r.school_id && Array.isArray(r.data)) b.rank.set(r.school_id, (r.data as unknown[]).map((x) => Number(x) || 0));
    if (r.kind === "office" && r.data && typeof r.data === "object") b.office = r.data as Record<string, [number, number]>;
  });
  return b;
}
/** Staff by rank for every school. A school that has not had its own teachers send records yet shows the baseline figures. */
export function schoolRankCounts(staff: StaffRow[], baseline?: Baseline): Map<string, number[]> {
  const live = new Map<string, number[]>();
  const fresh = new Set<string>();
  staff.forEach((s) => {
    if (!s.school_id || s.level_taught === "DEO") return;
    const a = live.get(s.school_id) ?? Array(32).fill(0);
    a[rscRankIndex(s.current_rank, s.professional_status === "PROFESSIONAL") * 2 + (s.sex === "MALE" ? 0 : 1)]++;
    live.set(s.school_id, a);
    if (!s.baseline) fresh.add(s.school_id);
  });
  const out = new Map<string, number[]>();
  const ids = new Set<string>([...live.keys(), ...(baseline ? baseline.rank.keys() : [])]);
  ids.forEach((id) => out.set(id, !fresh.has(id) && baseline?.rank.has(id) ? baseline.rank.get(id)! : live.get(id) ?? Array(32).fill(0)));
  return out;
}
/** Office staff (District Education Office) other than the Director, from records when there are any, else from the baseline. */
export const officeIsBaseline = (staff: StaffRow[]) => !staff.some((s) => s.level_taught === "DEO" && !s.baseline);
export function rankProfile(staff: StaffRow[], baseline?: Baseline) {
  const rows = RSC_RANKS.map((label) => ({ label, m: 0, f: 0 }));
  schoolRankCounts(staff, baseline).forEach((a) => a.forEach((x, k) => { if (k % 2 === 0) rows[k / 2].m += x; else rows[(k - 1) / 2].f += x; }));
  return rows;
}
export const ptrOf = ptr;
export const NATIONAL = NATIONAL_PTR;
