import { CIRCUITS, CLASSES, LEVELS, ageOn, enrol, pct, teachers, type EmisSchool, type Level, type Nums, type SchoolReturn, type StaffRow } from "./emisModel";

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
  return schools.filter((s) => s.active !== false || byRet.has(s.id)).map((school) => {
    const ret = byRet.get(school.id) ?? null;
    const n: Nums = ret?.n ?? {};
    const byLevel = {} as SchoolView["byLevel"];
    let boys = 0, girls = 0, all = 0, trained = 0;
    LEVELS.forEach((l) => {
      const b = enrol(n, l.key, "b"), g = enrol(n, l.key, "g");
      byLevel[l.key] = { b, g };
      boys += b; girls += g;
      all += teachers(n, l.key); trained += teachers(n, l.key, true);
    });
    return {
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
