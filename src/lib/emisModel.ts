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

/** Teaching staff grid asked by the RSC tool: professional / non-professional x male / female, per class (KG1 to P6) and for JHS / SHS. */
export const STAFF_CLASSES_GRID: { key: string; label: string; level: Level }[] = [
  { key: "kg1", label: "KG1", level: "kg" },
  { key: "kg2", label: "KG2", level: "kg" },
  ...[1, 2, 3, 4, 5, 6].map((i) => ({ key: `b${i}`, label: `PRI ${i}`, level: "pri" as Level })),
  { key: "jhs", label: "JHS (all classes)", level: "jhs" },
  { key: "shs", label: "SHS/TVET (all classes)", level: "shs" },
];
const classKeysOf = (l: Level) => STAFF_CLASSES_GRID.filter((c) => c.level === l).map((c) => c.key);
export const hasClassStaff = (n: Nums) => Object.keys(n).some((k) => k.startsWith("tp_") || k.startsWith("tn_"));
/** Teachers at a level. prof: true = professional only, false = non-professional only, undefined = all. sex: undefined = both. */
export function teachersBy(n: Nums, level: Level, prof?: boolean, sex?: "m" | "f"): number {
  const sexes = sex ? [sex] : (["m", "f"] as const);
  if (hasClassStaff(n)) {
    let t = 0;
    for (const c of classKeysOf(level)) for (const sx of sexes) {
      if (prof !== false) t += v(n, `tp_${c}_${sx}`);
      if (prof !== true) t += v(n, `tn_${c}_${sx}`);
    }
    return t;
  }
  // older returns: all teachers (t_) and trained (tt_) per level
  let all = 0, tr = 0;
  for (const sx of sexes) { all += v(n, `t_${level}_${sx}`); tr += v(n, `tt_${level}_${sx}`); }
  return prof === undefined ? all : prof ? tr : Math.max(0, all - tr);
}
export const teachers = (n: Nums, level: Level, trained = false) => teachersBy(n, level, trained ? true : undefined);
export const teachersAll = (n: Nums, trained = false) => LEVELS.reduce((a, l) => a + teachers(n, l.key, trained), 0);

/** National standards used in the district presentation (pupils per teacher). */
export const NATIONAL_PTR: Record<Level, number> = { kg: 35, pri: 35, jhs: 30, shs: 25 };

export const RSC_RANKS = ["Deputy Director", "Assistant Director I", "Assistant Director II", "Principal Supt. Professional", "Principal Supt. Non-Professional", "Snr. Supt. I Professional", "Snr. Supt. I Non-Professional", "Snr. Supt. II Professional", "Snr. Supt. II Non-Professional", "Superintendent I", "Superintendent II", "Principal Technical Instructor", "Snr. Supervisor Instructor", "Snr. Technical Instructor", "Pupil Teacher", "Others"];
const sq = (s: string | null | undefined) => (s ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
/** Which of the 16 RSC "staff by rank" columns a staff member belongs to (index into RSC_RANKS). */
export function rscRankIndex(rank: string | null | undefined, professional: boolean): number {
  const r = sq(rank);
  const pick = (a: number) => (professional ? a : a + 1);
  if (r === "DEPUTYDIRECTOR") return 0;
  if (r === "ASSISTANTDIRECTORI") return 1;
  if (r === "ASSISTANTDIRECTORII" || r === "ASSISTANTDIRECTOEII") return 2;
  if (r.startsWith("PRINCIPALSUP")) return pick(3);
  if (r === "SENIORSUPTI" || r === "SNRSUPTI" || r === "SENIORSUPERINTENDANTI") return pick(5);
  if (r === "SENIORSUPTII" || r === "SNRSUPTII" || r === "SENIORSUPERINTENDANTII") return pick(7);
  if (r === "SUPERINTENDANTI" || r === "SUPERINTENDENTI") return 9;
  if (r === "SUPERINTENDANTII" || r === "SUPERINTENDENTII") return 10;
  if (r === "PRINCIPALTECHINSTRUCTOR" || r === "PRINCIPALTECHNICALINSTRUCTOR") return 11;
  if (r === "SENIORSUPERVISORINSTRUCTOR" || r === "SNRSUPERVISORINSTRUCTOR") return 12;
  if (r === "SENIORTECHNICALINSTRUCTOR" || r === "SNRTECHNICALINSTRUCTOR") return 13;
  if (r === "PUPILTEACHER") return 14;
  return 15;
}

/** District Education Office summary rows, exactly as in the RSC "OFFICE STAFF SUMMARY" sheet. */
export const OFFICE_ROWS: { cat: "TEACHING" | "NON-TEACHING"; label: string; header?: boolean }[] = [
  ...["Deputy Director", "Assistant Director I", "Assistant Director II", "Principal Supt. Professional", "Principal Supt. Non-Professional", "Snr. Supt. I Professional", "Snr. Supt. I Non-Professional", "Snr. Supt. II Professional", "Snr. Supt. II Non-Professional", "Superintendent I", "Superintendent II", "Snr. Supervisor Instructor", "Snr. Technical Instructor"].map((label) => ({ cat: "TEACHING" as const, label })),
  ...(["ADMINISTRATIVE CLASS|H", "Chief Adm Office I", "Chief Adm Office II", "Deputy Chief Admin Office I", "Deputy Chief Admin Office II", "Principal Admin.", "Snr. Admin. Office", "Adninistrative Office", "Assit Adninistrative Office", "Snr. Cleark", "Clerk Grade I", "Clerk Grade II",
    "ACCOUNTING CLASS|H", "Chief Accountant Office I", "Chief Accountant Office II", "Deputy Chief Accountant I", "Deputy Chief Accountant II", "Principal Accountant", "Snr. Accountant", "Accountant", "Assit Accountant", "Snr. Accountant Cleark", "Accountant Cleark", "Accounts Assistant",
    "INTERNAL AUDIT CLASS|H", "Chief Internal Auditor I", "Chief Internal Auditor II", "Deputy Chief Internal Auditor I", "Deputy Chief Internal Auditor II", "Prin. Internal Auditor", "Snr. Internal Auditor", "Internal Auditor", "Assit. Internal Auditor", "Internal Audit Assit Gd. I", "Internal Audit Assit Gd. II", "Internal Audit Assit Gd. III",
    "SUPPLIES CLASS|H", "Chief Supply Officer", "Deputy Chief Supply Officer", "Prin. Supply Officer", "Supply Officer", "Principal Storekeeper", "Senior Storekeeper", "Storekeeper", "Assistant Storekeeper", "Store Assistant",
    "SECRETARY CLASS|H", "Prin. Private Secretary", "Snr. Private Secretary", "Private Secretary", "Stenographer Secretary", "Stenographer Gd. I", "Stenographer Gd. II", "Senior Typist", "Typist Gd. I", "Typist Gd. II",
    "SECURITY CLASS|H", "Chief Security Officer", "Deputy Chief Security Officer", "Principal Security Officer", "Senior Security Officer", "Security Officer", "Assit. Security Officer",
    "WATCHMEN/ GATEMAN|H", "Headwatchman/Gateman", "Snr. Watchman/Gateman", "Night Watchman/Gateman", "Day Watchman/Gateman",
    "DRIVER CLASS|H", "Yard Foreman", "Chief Driver", "Principal Driver", "Senior Driver", "Driver Gd. I", "Driver Gd. II", "Driver Gd. III", "Tractor Operator",
    "GENERAL LABOURER/CLEANER|H", "Chief Headman", "Labourer Headman", "Snr. Labourer/ Cleaner", "General Labourer", "Cleaner",
    "CONSERVACY LABOURERS|H", "Chief Cons. Headman", "Conservacy Headman", "Snr. Conservacy Labourer", "Conservacy Labourer",
    "MESSENGERS|H", "Chief Messenger", "Messenger", "RECEPTION|H", "Receptionist"] as string[]).map((x) => ({ cat: "NON-TEACHING" as const, label: x.replace("|H", ""), header: x.endsWith("|H") ? true : undefined })),
];
/** Ranks offered to District Education Office staff in the teacher form (first 13 are the teaching ranks, then every office rank). */
export const OFFICE_RANK_CHOICES = Array.from(new Set([
  "DEPUTY DIRECTOR", "ASSISTANT DIRECTOR I", "ASSISTANT DIRECTOR II", "PRINCIPAL SUPERINTENDANT", "SENIOR SUPT I", "SENIOR SUPT II", "SUPERINTENDANT I", "SUPERINTENDANT II", "SENIOR SUPERVISOR INSTRUCTOR", "SENIOR TECHNICAL INSTRUCTOR", "DIRECTOR II", "DIRECTOR I",
  ...OFFICE_ROWS.filter((r) => r.cat === "NON-TEACHING" && !r.header).map((r) => r.label.toUpperCase()),
]));
/** Index into OFFICE_ROWS for a District Education Office staff member, or -1 if the rank is not in the sheet. */
const TEACHING_LABEL: Record<number, string> = {
  0: "Deputy Director", 1: "Assistant Director I", 2: "Assistant Director II", 3: "Principal Supt. Professional", 4: "Principal Supt. Non-Professional",
  5: "Snr. Supt. I Professional", 6: "Snr. Supt. I Non-Professional", 7: "Snr. Supt. II Professional", 8: "Snr. Supt. II Non-Professional",
  9: "Superintendent I", 10: "Superintendent II", 12: "Snr. Supervisor Instructor", 13: "Snr. Technical Instructor",
};
export function officeRowIndex(rank: string | null | undefined, professional: boolean): number {
  const l = TEACHING_LABEL[rscRankIndex(rank, professional)];
  if (l) return OFFICE_ROWS.findIndex((x) => x.label === l);
  return OFFICE_ROWS.findIndex((x) => !x.header && sq(x.label) === sq(rank));
}

export interface SchoolReturn {
  id: string; school_id: string; period: string; circuit: string | null; emis_code: string | null; head_name: string | null; head_phone: string | null;
  status: string | null; school_email: string | null; n: Nums; x: Record<string, string>; bank_name: string | null; account_number: string | null; branch: string | null;
  submitted_at: string; updated_at: string; update_count: number;
}

export interface StaffRow {
  id: string; period: string; school_id: string | null; circuit: string | null; ssf_number: string | null; staff_id: string | null; name: string; dob: string | null;
  sex: string | null; type_of_teacher: string | null; status: string | null; level_taught: string | null; class_taught: string | null; subject_taught: string | null;
  schedule: string | null; ntc_license: string | null; professional_status: string | null; first_appointment: string | null; date_posted: string | null;
  current_rank: string | null; effective_date: string | null; highest_academic: string | null; academic_specialization: string | null;
  highest_professional: string | null; professional_specialization: string | null; additional_responsibility: string | null; contact: string | null;
  email: string | null; ghana_card: string | null; date_assigned_head: string | null; baseline?: boolean; payslip_grade: string | null; grade_and_point: string | null; reposted: string | null;
  bank_name: string | null; account_number: string | null; branch: string | null; home_town: string | null; submitted_at: string; updated_at: string; update_count: number;
}

export const SEX = ["MALE", "FEMALE"];
export const TEACHER_TYPES = ["HEADTEACHER", "CLASS/SUBJECT TEACHER", "TEACHER IN ADMINISTRATION"];
export const STAFF_STATUS = ["TEACHING", "NON-TEACHING"];
export const STAFF_LEVELS = ["KG", "PRIMARY", "JHS", "SHS", "DEO"];
export const STAFF_CLASSES = ["KG 1", "KG 2", "P 1", "P2", "P3", "P4", "P5", "P6"];
export const PROF_STATUS = ["PROFESSIONAL", "NON-PROFESSIONAL"];
export const RANKS_SCHOOL_NOTE = "";
export const RANKS = ["CRAFT INSTRUCTOR", "DEPUTY DIRECTOR", "DIRECTOR II", "ASSISTANT DIRECTOR I", "ASSISTANT DIRECTOR II", "PRINCIPAL SUPERINTENDANT", "PRINCIPAL TECH INSTRUCTOR", "PUPIL TEACHER", "SENIOR CRAFT INSTRUCTOR", "SENIOR SUPERVISOR INSTRUCTOR", "SENIOR SUPT I", "SENIOR SUPT II", "SENIOR TECHNICAL INSTRUCTOR", "SUPERINTENDANT I", "SUPERINTENDANT II", "SUPERVISOR INSTRUCTOR", "TECHNICAL INSTRUCTOR", "TRAINEE TEACHER", "LABORER", "NIGHT WATCHMAN", "DEPUTY CHIEF ACCOUNTANT", "CHIEF ACCOUNTANT I", "CHIEF ACCOUNTANT II", "PRINCIPAL ACCOUNTANT", "CLEANER"];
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

/* ===================================================== enrolment by age (RSC census form, section 9) */
export const AGE_MIN = 1, AGE_MAX = 17;
export const AGE_ROWS = Array.from({ length: AGE_MAX }, (_, i) => i + 1);
export const ageLabel = (a: number) => (a <= AGE_MIN ? "1 year or less" : a >= AGE_MAX ? "17 years or more" : `${a} years`);
/** Classes on the age form with the ages the official form leaves open (lo..hi). */
export const AGE_CLASSES: { key: string; label: string; level: Level | "nur"; lo: number; hi: number }[] = [
  { key: "nur", label: "Creche / Nursery", level: "nur", lo: 1, hi: 3 },
  { key: "kg1", label: "KG 1", level: "kg", lo: 3, hi: 6 },
  { key: "kg2", label: "KG 2", level: "kg", lo: 4, hi: 6 },
  { key: "b1", label: "P1", level: "pri", lo: 5, hi: 9 },
  { key: "b2", label: "P2", level: "pri", lo: 6, hi: 10 },
  { key: "b3", label: "P3", level: "pri", lo: 7, hi: 11 },
  { key: "b4", label: "P4", level: "pri", lo: 8, hi: 12 },
  { key: "b5", label: "P5", level: "pri", lo: 9, hi: 13 },
  { key: "b6", label: "P6", level: "pri", lo: 10, hi: 14 },
  { key: "j1", label: "JHS 1", level: "jhs", lo: 11, hi: 15 },
  { key: "j2", label: "JHS 2", level: "jhs", lo: 12, hi: 16 },
  { key: "j3", label: "JHS 3", level: "jhs", lo: 13, hi: 17 },
];
export const ageKey = (cls: string, age: number, sex: "b" | "g") => `a_${cls}_${age}_${sex}`;
/** Official school-going ages per level (inclusive). */
export const OFFICIAL_AGE: Partial<Record<Level, [number, number]>> = { kg: [4, 5], pri: [6, 11], jhs: [12, 14] };
/** Boys / girls on the age form for one class (all ages added up). */
export function ageClassTotal(n: Nums, cls: string, sex: "b" | "g"): number {
  let t = 0;
  for (const a of AGE_ROWS) t += v(n, ageKey(cls, a, sex));
  return t;
}
export const hasAges = (n: Nums) => Object.keys(n).some((k) => k.startsWith("a_"));
/** The enrolment key for a class on the age form (nursery uses nur_b / nur_g, others use the same key as the enrolment grid). */
export const enrolOfClass = (n: Nums, cls: string, sex: "b" | "g") => v(n, `${cls}_${sex}`);

/* ===================================================== senior high school (SHS census template) */
export const SHS_GRADES: { key: string; label: string }[] = [{ key: "s1", label: "SH1" }, { key: "s2", label: "SH2" }, { key: "s3", label: "SH3" }];
export const SHS_AGES = [14, 15, 16, 17, 18, 19, 20, 21, 22, 23];
export const shsAgeLabel = (a: number) => (a <= 14 ? "14 years or less" : a >= 23 ? "23 years and above" : `${a} years`);
export const shsAgeKey = (cls: string, age: number, sex: "b" | "g") => `sa_${cls}_${age}_${sex}`;
export const SHS_NAME_RE = /\b(SHS|S\.H\.S|SENIOR HIGH|SENIOR SECONDARY|SECONDARY|TVET)\b/i;
export function shsGradeTotal(n: Record<string, number | string | undefined>, cls: string, sex: "b" | "g"): number {
  let t = 0;
  for (const a of SHS_AGES) t += Number(n[shsAgeKey(cls, a, sex)]) || 0;
  return t;
}
export const hasShsAges = (n: Nums) => Object.keys(n).some((k) => k.startsWith("sa_"));
export const SHS_MOVES: { key: string; label: string }[] = [
  { key: "tin", label: "Students transferred IN from other schools this school year" },
  { key: "drop", label: "Students who DROPPED out last year (known drop-outs only)" },
  { key: "rep", label: "Students REPEATING a grade this year" },
  { key: "att", label: "Total students' attendance in February" },
];
export const SHS_PROGRAMMES: { key: string; label: string }[] = [
  { key: "sci", label: "Science" }, { key: "agr", label: "Agriculture" }, { key: "bus", label: "Business" },
  { key: "art", label: "General Arts" }, { key: "lan", label: "Language" }, { key: "hec", label: "Home Economics" },
];
export const progKey = (prog: string, grade: string, sex: "b" | "g") => `prog_${prog}_${grade}_${sex}`;
export function progGradeTotal(n: Record<string, number | string | undefined>, grade: string, sex: "b" | "g"): number {
  return SHS_PROGRAMMES.reduce((a, p) => a + (Number(n[progKey(p.key, grade, sex)]) || 0), 0);
}
