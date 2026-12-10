/**
 * Fast report generation for a whole class OR a chosen set of learners.
 *
 * Everything the checks need is fetched ONCE for the class, every learner is
 * checked in memory, and the reports are saved a few at a time. PDF files are
 * built only when someone asks for one.
 *
 * loadPlan() powers the "Choose learners" option: it lists the class with each
 * learner's assessment status and anything still missing, without generating
 * anything (so nothing is counted for payment yet).
 */
import { rest } from "@/lib/supabaseClient";
import { CloudSchoolService } from "./SchoolService";
import { CloudReportTemplateService } from "./ReportTemplateService";
import { CloudReportRecordService } from "./ReportRecordService";
import { CloudEnrollmentService } from "./EnrollmentService";
import { CloudStudentService } from "./StudentService";
import { buildClassSnapshots, type ReportValidationIssue } from "./ReportDataService";
import type { ReportSnapshot } from "@reporting/ReportSnapshot.types";
import type { ClassRow, LevelRow, TermRow, GeneratedReportRow, ScoreRecordRow } from "@/types/database";

export interface BatchItem {
  studentId: string;
  name: string;
  report: GeneratedReportRow;
  snapshot: ReportSnapshot;
}

export interface BatchFailure {
  studentId: string;
  name: string;
  error: string;
}

export interface BatchResult {
  items: BatchItem[];
  failed: BatchFailure[];
}

export type EntryStatus = "DRAFT" | "COMPLETED" | "VERIFIED" | "FINALIZED";

export interface PlanRow {
  studentId: string;
  name: string;
  code: string;
  /** Assessment entry status of the learner's class for this term. */
  status: EntryStatus;
  /** What is still missing for this learner (empty = ready to generate). */
  issues: string[];
}

export interface ClassPlan {
  status: EntryStatus;
  classIssues: string[];
  rows: PlanRow[];
}

async function runPool<T>(list: T[], size: number, fn: (item: T, index: number) => Promise<void>): Promise<void> {
  let next = 0;
  const workers = Array.from({ length: Math.min(size, list.length) }, async () => {
    while (next < list.length) {
      const i = next;
      next += 1;
      await fn(list[i], i);
    }
  });
  await Promise.all(workers);
}

async function prepare(classId: string, termId: string, studentIds: string[], templateCode?: string) {
  const [[cls], [term], school, records] = await Promise.all([
    rest.select<ClassRow>("classes", { filters: { id: `eq.${classId}` }, limit: 1 }),
    rest.select<TermRow>("terms", { filters: { id: `eq.${termId}` }, limit: 1 }),
    CloudSchoolService.getProfile(),
    CloudReportRecordService.getForStudents(termId, studentIds),
  ]);
  const [level] = cls
    ? await rest.select<LevelRow>("levels", { filters: { id: `eq.${cls.level_id}` }, limit: 1 })
    : [undefined];
  const [session] = await rest.select<{ status: string }>("assessment_sessions", {
    select: "status",
    filters: { class_id: `eq.${classId}`, term_id: `eq.${termId}` },
    limit: 1,
  });
  const status = ((session?.status as EntryStatus | undefined) ?? "DRAFT") as EntryStatus;
  const recordByStudent = new Map(records.map((r) => [r.student_id, r]));
  const isKg = level?.assessment_mode === "skill-checklist";

  // Class-wide problems (same for everyone in the class).
  const shared: ReportValidationIssue[] = [];
  if (status !== "FINALIZED") {
    shared.push({
      code: "ASSESSMENT_NOT_FINALIZED",
      message: "This class's assessment for the selected term has not been finalized yet.",
    });
  }
  if (templateCode !== undefined && !templateCode) {
    shared.push({
      code: "NO_TEMPLATE_MAPPED",
      message: "No report template is mapped to this student's level yet - configure one under Settings - Report Templates.",
    });
  }
  if (!term?.vacation_date || !term?.reopening_date || !term?.total_school_days) {
    shared.push({
      code: "INCOMPLETE_TERM",
      message: "This term's vacation date, reopening date or total school days are not fully configured.",
    });
  }
  if (!school?.name || !school?.school_code) {
    shared.push({
      code: "INCOMPLETE_SCHOOL_INFO",
      message: "School information is not fully configured yet - see School Setup.",
    });
  }

  const ownIssues = (studentId: string): ReportValidationIssue[] => {
    const issues: ReportValidationIssue[] = [];
    const rec = recordByStudent.get(studentId);
    if (isKg) {
      if (!rec?.general_comment?.trim()) {
        issues.push({ code: "MISSING_REMARKS", message: "The General Progress Comment has not been entered yet." });
      }
    } else if (!rec?.class_teacher_remark?.trim()) {
      issues.push({ code: "MISSING_REMARKS", message: "The Class Teacher's Remark has not been entered yet." });
    }
    if (rec?.days_present === undefined || rec?.days_present === null) {
      issues.push({ code: "MISSING_ATTENDANCE", message: "Attendance (days present) has not been recorded yet." });
    }
    if (term?.term_number === 3 && !rec?.progression?.trim()) {
      issues.push({
        code: "MISSING_PROMOTION",
        message: isKg ? "The Progression decision has not been entered yet." : "The Promotion decision has not been entered yet.",
      });
    }
    return issues;
  };

  return { term, school, status, shared, ownIssues };
}

class BatchReportServiceImpl {
  /** The class list for the "Choose learners" option. Generates nothing. */
  async loadPlan(classId: string, termId: string): Promise<ClassPlan> {
    const roster = await CloudEnrollmentService.getRoster(termId, classId);
    const students = (await CloudStudentService.listByIds(roster.map((e) => e.student_id))).filter(
      (s) => s.status === "ACTIVE"
    );
    const ctx = await prepare(classId, termId, students.map((s) => s.id));
    const rows: PlanRow[] = students
      .map((s) => ({
        studentId: s.id,
        name: [s.first_name, s.middle_name, s.last_name].filter(Boolean).join(" "),
        code: s.student_id,
        status: ctx.status,
        issues: ctx.ownIssues(s.id).map((i) => i.message),
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
    return { status: ctx.status, classIssues: ctx.shared.map((i) => i.message), rows };
  }

  /**
   * Generates reports for the whole class, or only for onlyStudentIds when given.
   * Only reports that are actually saved here are counted for payment.
   */
  async generateClass(
    classId: string,
    termId: string,
    onProgress?: (done: number, total: number) => void,
    onlyStudentIds?: string[]
  ): Promise<BatchResult> {
    const snapshots = await buildClassSnapshots(classId, termId);
    const wanted = onlyStudentIds ? new Set(onlyStudentIds) : null;
    const studentIds = Array.from(snapshots.keys()).filter((id) => !wanted || wanted.has(id));
    const total = studentIds.length;
    if (total === 0) return { items: [], failed: [] };
    onProgress?.(0, total);

    const first = snapshots.get(studentIds[0]) as ReportSnapshot;
    const templateCode = first.templateCode;
    const ctx = await prepare(classId, termId, studentIds, templateCode);
    const school = ctx.school;
    const term = ctx.term;
    const template = school ? await CloudReportTemplateService.getByCode(school.id, templateCode) : null;
    const [latest] = await rest.select<Pick<ScoreRecordRow, "updated_at">>("score_records", {
      select: "updated_at",
      filters: { term_id: `eq.${termId}`, student_id: `in.(${studentIds.join(",")})` },
      order: "updated_at.desc",
      limit: 1,
    });
    const sourceUpdatedAt = latest?.updated_at ?? null;

    const items: BatchItem[] = [];
    const failed: BatchFailure[] = [];
    const ready: string[] = [];
    for (const id of studentIds) {
      const snap = snapshots.get(id) as ReportSnapshot;
      const issues = [...ctx.ownIssues(id), ...ctx.shared];
      if (issues.length > 0) {
        failed.push({ studentId: id, name: snap.student.fullName, error: issues[0].message });
      } else {
        ready.push(id);
      }
    }
    let done = failed.length;
    onProgress?.(done, total);

    await runPool(ready, 5, async (id) => {
      const snap = snapshots.get(id) as ReportSnapshot;
      try {
        const report = await rest.rpc<GeneratedReportRow>("freeze_report", {
          p_student_id: id,
          p_term_id: termId,
          p_class_id: classId,
          p_academic_year_id: term?.academic_year_id ?? null,
          p_template_code: snap.templateCode,
          p_template_version: template?.component_version ?? 1,
          p_source_assessment_updated_at: sourceUpdatedAt,
          p_snapshot_data: snap as unknown as Record<string, unknown>,
        });
        items.push({ studentId: id, name: snap.student.fullName, report, snapshot: snap });
      } catch (err) {
        failed.push({
          studentId: id,
          name: snap.student.fullName,
          error: err instanceof Error ? err.message : "Could not save this report.",
        });
      }
      done += 1;
      onProgress?.(done, total);
    });

    items.sort((a, b) => a.name.localeCompare(b.name));
    failed.sort((a, b) => a.name.localeCompare(b.name));
    return { items, failed };
  }
}

export const BatchReportService = new BatchReportServiceImpl();
