/** Shared lists, types and sums for the district EMIS (forms + dashboard). */

export const CIRCUITS = ["HIAWA", "MANSO-AMENFI", "ANAKUM", "AMUNI", "ANYINABRIM", "ACHICHIRE", "AGONA AMENFI", "AGONA AMENFI EAST", "ADJAKAA MANSO", "SOMPRE", "BONSIE", "ANKWASO"];

export interface EmisSchool { id: string; name: string; status: "public" | "private"; active?: boolean }
export interface EmisPublicInfo { ok: boolean; kind?: "school" | "teacher"; district?: string; period?: string; circuits?: string[]; schools?: EmisSchool[] }

/** Enrolment grid: key prefix, label, level */
export type Level = "kg" | "pri" | "jhs" | "shs";
export const CLASSES: { key: string; label: string; level: Level }[] = [
  { key: "kg1", label: "KG1", level: "kg" },
  { key: "kg2", label: "KG2", level: "kg" },
  ...[1, 2, 3, 4, 5, 6].map((i) => ({ key: `b${i}`, label: `B${i}`, level: "pri" as Level })),
  ...[1, 2, 3].map((i) => ({ key: `j${i}`, label: `JHS${i}`, level: "jhs" as Level })),
  ...[1, 2, 3].map((i) => ({ key: `s${i}`, label: `SHS/TVET${i}`, level: "shs" as Level })),
];
export const LEVELS: { key: Level; label: string }[] = [
  { key: "kg", label: "KG" },
  { key: "pri", label: "Primary" },
  { key: "jhs", label: "JHS" },
  { key: "shs", label: "SHS/TVET" },
];

export type Nums = Record<string, number | undefined>;
const v = (n: Nums, k: string) => n[k] ?? 0;
export const enrol = (n: Nums, level: Level, sex: "b" | "g") => CLASSES.filter((c) => c.level === level).reduce((a, c) => a + v(n, `${c.key}_${sex}`), 0);
export const enrolTotal = (n: Nums) => LEVELS.reduce((a, l) => a + enrol(n, l.key, "b") + enrol(n, l.key, "g"), 0);
export const teachers = (n: Nums, level: Level, trained = false) => v(n, `${trained ? "tt" : "t"}_${level}_m`) + v(n, `${trained ? "tt" : "t"}_${level}_f`);
export const teachersAll = (n: Nums, trained = false) => LEVELS.reduce((a, l) => a + teachers(n, l.key, trained), 0);

export interface SchoolReturn {
  id: string; school_id: string; period: string; circuit: string | null; emis_code: string | null; head_name: string | null; head_phone: string | null;
  status: string | null; school_email: string | null; n: Nums; bank_name: string | null; account_number: string | null; branch: string | null;
  submitted_at: string; updated_at: string; update_count: number;
}

export interface StaffRow {
  id: string; period: string; school_id: string | null; circuit: string | null; ssf_number: string | null; staff_id: string | null; name: string; dob: string | null;
  sex: string | null; type_of_teacher: string | null; status: string | null; level_taught: string | null; class_taught: string | null; subject_taught: string | null;
  schedule: string | null; ntc_license: string | null; professional_status: string | null; first_appointment: string | null; date_posted: string | null;
  current_rank: string | null; effective_date: string | null; highest_academic: string | null; academic_specialization: string | null;
  highest_professional: string | null; professional_specialization: string | null; additional_responsibility: string | null; contact: string | null;
  email: string | null; ghana_card: string | null; payslip_grade: string | null; grade_and_point: string | null; reposted: string | null;
  bank_name: string | null; account_number: string | null; branch: string | null; home_town: string | null; submitted_at: string; updated_at: string; update_count: number;
}

export const SEX = ["MALE", "FEMALE"];
export const TEACHER_TYPES = ["HEADTEACHER", "CLASS/SUBJECT TEACHER", "TEACHER IN ADMINISTRATION"];
export const STAFF_STATUS = ["TEACHING", "NON-TEACHING"];
export const STAFF_LEVELS = ["KG", "PRIMARY", "JHS", "SHS", "DEO"];
export const STAFF_CLASSES = ["KG 1", "KG 2", "P 1", "P2", "P3", "P4", "P5", "P6"];
export const PROF_STATUS = ["PROFESSIONAL", "NON-PROFESSIONAL"];
export const RANKS = ["CRAFT INSTRUCTOR", "DEPUTY DIRECTOR", "DIRECTOR II", "ASSISTANT DIRECTOR I", "ASSISTANT DIRECTOE II", "PRINCIPAL SUPERINTENDANT", "PRINCIPAL TECH INSTRUCTOR", "PUPIL TEACHER", "SENIOR CRAFT INSTRUCTOR", "SENIOR SUPERVISOR INSTRUCTOR", "SENIOR SUPT I", "SENIOR SUPT II", "SENIOR TECHNICAL INSTRUCTOR", "SUPERINTENDANT I", "SUPERINTENDANT II", "SUPERVISOR INSTRUCTOR", "TECHNICAL INSTRUCTOR", "TRAINEE TEACHER", "LABORER", "NIGHT WATCHMAN", "DEPUTY CHIEF ACCOUNTANT", "CHIEF ACCOUNTANT I", "CHIEF ACCOUNTANT II", "PRINCIPAL ACCOUNTANT", "CLEANER"];
export const ACADEMIC = ["MSLC", "BECE", "GCE O' LEVEL", "WASSCE/SSSCE", "DIPLOMA", "DEGREE", "POST GRADUATE CERTIFICATE", "POST GRADUATE DIPLOMA", "MASTERS DEGREE", "PHD", "TECHNICIAN", "HND", "OTHERS"];
export const PROFESSIONAL = ["CERT 'A", "DIPLOMA", "DEGREE", "POST GRADUATE CERT", "POST GRADUATE DIPLOMA", "MASTERS DEGREE", "PHD", "OTHERS"];

export const SENSITIVE = ["ghana_card", "ssf_number", "account_number", "dob", "contact", "email"] as const;

export function mask(s: string | null | undefined): string {
  if (!s) return "";
  return s.length <= 4 ? "••••" : "•".repeat(s.length - 3) + s.slice(-3);
}
export function ageOn(dob: string | null, now = new Date()): number | null {
  if (!dob) return null;
  const d = new Date(dob);
  if (isNaN(d.getTime())) return null;
  let a = now.getFullYear() - d.getFullYear();
  const m = now.getMonth() - d.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < d.getDate())) a--;
  return a;
}
export const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 10 : 0);
