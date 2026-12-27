/**
 * A learner's full academic history: every term they were enrolled in, with
 * the class, every subject score, the overall result and the term's
 * attendance/remarks. Nothing here is deleted when a learner moves to a new
 * term or class - this just gathers what is already kept.
 */
import { rest } from "@/lib/supabaseClient";
import { CloudAcademicYearService } from "@services/cloud/AcademicYearService";
import { CloudTermService } from "@services/cloud/TermService";
import { CloudLevelService } from "@services/cloud/LevelService";
import { CloudStudentService } from "@services/cloud/StudentService";
import { CloudGradeBandService } from "@services/cloud/GradeBandService";
import { computeOverallForStudent, computeSubjectTotal, findGradeBand, resolveGradeBandsForLevel } from "@services/AssessmentCalculationEngine";
import type { ClassRow, EnrollmentRow, LearningAreaRow, ReportRecordRow, ScoreRecordRow, SkillAssessmentRecordRow, SkillRow, StudentRow, SubjectRow, TermRow } from "@/types/database";

export const RATING_LABEL: Record<string, string> = { G: "Gold", S: "Silver", B: "Bronze", X: "Not yet assessed", O: "Absent" };

export interface HistorySkillArea {
  area: string;
  skills: Array<{ description: string; rating: string; label: string; comment: string }>;
}

export interface HistorySubject {
  name: string;
  sba: number | null;
  exam: number | null;
  total: number | null;
  grade: string;
}

export interface HistoryTerm {
  termId: string;
  yearLabel: string;
  termName: string;
  termNumber: number;
  className: string;
  levelId: string;
  levelName: string;
  subjects: HistorySubject[];
  /** Kindergarten: skill ratings by learning area (used instead of scores). */
  skillAreas: HistorySkillArea[];
  average: number | null;
  overallGrade: string;
  daysPresent: number | null;
  remarks: Array<{ label: string; text: string }>;
}

export interface GradeKeyRow {
  code: string;
  label: string;
  min: number;
  max: number;
}

export interface StudentHistory {
  student: StudentRow;
  fullName: string;
  terms: HistoryTerm[];
  /** Grade key of the most recent scored term, for the transcript. */
  gradeKey: GradeKeyRow[];
}

export function fullNameOf(s: StudentRow): string {
  return [s.first_name, s.middle_name, s.last_name].filter(Boolean).join(" ");
}

class AcademicHistoryServiceImpl {
  async load(studentId: string): Promise<StudentHistory> {
    const student = await CloudStudentService.getById(studentId);
    if (!student) throw new Error("Learner not found.");
    const schoolId = student.school_id;

    const [enrollments, years, levels, classes, subjects, scores, bands, records, skillRecs, skills, areas] = await Promise.all([
      rest.select<EnrollmentRow>("enrollments", { filters: { student_id: `eq.${studentId}` } }),
      CloudAcademicYearService.list(schoolId),
      CloudLevelService.list(schoolId),
      rest.select<ClassRow>("classes", { filters: { school_id: `eq.${schoolId}` } }),
      rest.select<SubjectRow>("subjects", { filters: { school_id: `eq.${schoolId}` }, order: "sort_order.asc" }),
      rest.select<ScoreRecordRow>("score_records", { filters: { student_id: `eq.${studentId}` } }),
      CloudGradeBandService.getAll(schoolId),
      rest.select<ReportRecordRow>("report_records", { filters: { student_id: `eq.${studentId}` } }),
      rest.select<SkillAssessmentRecordRow>("skill_assessment_records", { filters: { student_id: `eq.${studentId}` } }),
      rest.select<SkillRow>("skills", { filters: { school_id: `eq.${schoolId}` }, order: "sort_order.asc" }),
      rest.select<LearningAreaRow>("learning_areas", { filters: { school_id: `eq.${schoolId}` }, order: "sort_order.asc" }),
    ]);

    const termLists = await Promise.all(years.map((y) => CloudTermService.list(y.id, schoolId).then((ts) => ts.map((t) => ({ t, y })))));
    const termMap = new Map<string, { t: TermRow; yearLabel: string }>();
    termLists.flat().forEach(({ t, y }) => termMap.set(t.id, { t, yearLabel: y.label }));

    const classById = new Map(classes.map((c) => [c.id, c]));
    const levelById = new Map(levels.map((l) => [l.id, l]));
    const subjectById = new Map(subjects.map((s) => [s.id, s]));

    const skillById = new Map(skills.map((s) => [s.id, s]));
    const areaById = new Map(areas.map((a) => [a.id, a]));
    const termIds = new Set<string>([...enrollments.map((e) => e.term_id), ...scores.map((s) => s.term_id), ...skillRecs.map((s) => s.term_id)]);
    const terms: HistoryTerm[] = [];
    termIds.forEach((termId) => {
      const info = termMap.get(termId);
      if (!info) return;
      const enr = enrollments.find((e) => e.term_id === termId);
      const cls = enr ? classById.get(enr.class_id) : undefined;
      const levelId = enr?.level_id ?? cls?.level_id ?? "";
      const levelBands = resolveGradeBandsForLevel(bands, levelId);
      const rows: HistorySubject[] = scores
        .filter((s) => s.term_id === termId)
        .map((s) => {
          const total = computeSubjectTotal(s.sba_score, s.exam_score);
          const gb = findGradeBand(total, levelBands);
          return {
            name: subjectById.get(s.subject_id)?.name ?? "Subject",
            sba: s.sba_score,
            exam: s.exam_score,
            total,
            grade: gb?.code ?? "",
            order: subjectById.get(s.subject_id)?.sort_order ?? 999,
          };
        })
        .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name))
        .map((r): HistorySubject => ({ name: r.name, sba: r.sba, exam: r.exam, total: r.total, grade: r.grade }));
      const totals = rows.map((r) => r.total).filter((x): x is number => x !== null);
      const overall = totals.length ? computeOverallForStudent(totals, levelBands) : null;
      const rec = records.find((r) => r.term_id === termId);
      const remarks: Array<{ label: string; text: string }> = [];
      if (rec?.class_teacher_remark) remarks.push({ label: "Class teacher", text: rec.class_teacher_remark });
      if (rec?.headteacher_remark) remarks.push({ label: "Head teacher", text: rec.headteacher_remark });
      if (rec?.conduct_remark) remarks.push({ label: "Conduct", text: rec.conduct_remark });
      if (rec?.interest_remark) remarks.push({ label: "Interest", text: rec.interest_remark });
      const skillAreas: HistorySkillArea[] = [];
      skillRecs
        .filter((r) => r.term_id === termId && r.rating)
        .sort((a, b) => (skillById.get(a.skill_id)?.sort_order ?? 0) - (skillById.get(b.skill_id)?.sort_order ?? 0))
        .forEach((r) => {
          const sk = skillById.get(r.skill_id);
          if (!sk) return;
          const areaName = areaById.get(sk.learning_area_id)?.name ?? "Skills";
          let grp = skillAreas.find((g) => g.area === areaName);
          if (!grp) {
            grp = { area: areaName, skills: [] };
            skillAreas.push(grp);
          }
          grp.skills.push({ description: sk.description, rating: r.rating ?? "", label: RATING_LABEL[r.rating ?? ""] ?? "", comment: r.comment ?? "" });
        });
      terms.push({
        termId,
        yearLabel: info.yearLabel,
        termName: info.t.term_name,
        termNumber: info.t.term_number,
        className: cls?.name ?? "-",
        levelId,
        levelName: levelById.get(levelId)?.name ?? "",
        subjects: rows,
        skillAreas,
        average: overall ? Math.round(overall.average * 10) / 10 : null,
        overallGrade: overall?.grade?.code ?? "",
        daysPresent: rec?.days_present ?? null,
        remarks,
      });
    });
    terms.sort((a, b) => b.yearLabel.localeCompare(a.yearLabel) || b.termNumber - a.termNumber);
    const scored = terms.find((t) => t.subjects.length > 0);
    const gradeKey: GradeKeyRow[] = scored
      ? resolveGradeBandsForLevel(bands, scored.levelId)
          .map((b) => ({ code: b.code, label: b.label, min: b.minScore, max: b.maxScore }))
          .sort((a, b) => b.min - a.min)
      : [];
    return { student, fullName: fullNameOf(student), terms, gradeKey };
  }
}

export const AcademicHistoryService = new AcademicHistoryServiceImpl();
