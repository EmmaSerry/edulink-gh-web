import { useEffect, useMemo, useRef, useState } from "react";
import { useCloudAuth } from "@contexts/CloudAuthContext";
import { CloudTermService } from "@services/cloud/TermService";
import { CloudClassService } from "@services/cloud/ClassService";
import { CloudLevelService } from "@services/cloud/LevelService";
import { CloudSubjectService } from "@services/cloud/SubjectService";
import { CloudLearningAreaService } from "@services/cloud/LearningAreaService";
import { CloudSkillService } from "@services/cloud/SkillService";
import { CloudSkillAssessmentService } from "@services/cloud/SkillAssessmentService";
import { CloudSkillSelectionService } from "@services/cloud/SkillSelectionService";
import { CloudEnrollmentService } from "@services/cloud/EnrollmentService";
import { CloudStudentService } from "@services/cloud/StudentService";
import { CloudScoreRecordService } from "@services/cloud/ScoreRecordService";
import { CloudAssessmentSessionService } from "@services/cloud/AssessmentSessionService";
import { downloadCsv } from "@/lib/csvExport";
import { CloudSchoolService } from "@services/cloud/SchoolService";
import { ScoreSheetDialog, type SavedMark } from "@components/scoresheet/ScoreSheetDialog";
import type {
  TermRow,
  ClassRow,
  LevelRow,
  SubjectRow,
  LearningAreaRow,
  SkillRow,
  SkillRating,
  StudentRow,
  AssessmentSessionRow,
  AssessmentSessionStatus,
} from "@/types/database";

const STATUS_LABEL: Record<AssessmentSessionStatus, string> = {
  DRAFT: "Draft",
  COMPLETED: "Completed",
  VERIFIED: "Verified",
  FINALIZED: "Finalized",
};

/** Item 12 of the KG report redesign - the standard quick-fill text
 *  for each proficiency rating's Comments column, applied automatically
 *  the first time a rating is picked (see handleRatingSelect below).
 *  Deliberately doesn't cover X/O - those aren't proficiency levels, so
 *  there's no "how they did" comment to suggest. */
const DEFAULT_SKILL_COMMENT: Record<string, string> = {
  G: "Keep it up",
  S: "Can do better",
  B: "More room for improvement",
};

/** Every phrase this app has ever auto-filled - used to tell "the
 *  teacher typed their own note" apart from "this is still whatever we
 *  last auto-filled" so correcting a rating can safely replace the
 *  comment instead of only filling it in when blank (see
 *  handleRatingSelect below - this was the actual bug behind "when I
 *  change the level again for the same skill... the old comment still
 *  remains"). */
const KNOWN_DEFAULT_COMMENTS = new Set(Object.values(DEFAULT_SKILL_COMMENT));

const STATUS_BADGE: Record<AssessmentSessionStatus, string> = {
  DRAFT: "text-bg-secondary",
  COMPLETED: "text-bg-info",
  VERIFIED: "text-bg-warning",
  FINALIZED: "text-bg-success",
};

function fullNameOf(s: StudentRow): string {
  return [s.first_name, s.middle_name, s.last_name].filter(Boolean).join(" ");
}

/**
 * Assessment entry, covering both assessment modes a level can use:
 *
 * - "scored" levels (Lower Primary, Upper Primary, JHS): a Subject
 *   picker plus an SBA/Exam score table, one subject at a time.
 * - "skill-checklist" levels (KG1/KG2): a Learning Area picker
 *   cascading to a Skill picker, plus a G/S/B/X/O rating + comment
 *   table for the selected skill, one skill at a time - the NaCCA
 *   Kindergarten Learner Report Form's rating scale.
 *
 * Deliberately one-subject/skill-at-a-time rather than a single giant
 * all-subjects grid: it's a smaller, safer version of this screen to
 * ship and verify, and matches how a teacher marking one thing at a
 * time actually works. A combined grid can replace this once this
 * simpler version has been used for real.
 *
 * Report generation requires the session to reach FINALIZED (see
 * ReportDataService.validateReportPrerequisites), so entry is only
 * editable while the session is still in DRAFT - once moved forward,
 * re-opening to DRAFT (an admin-only action) is required to edit again,
 * exactly matching the lifecycle enforced server-side by
 * change_assessment_status().
 */
export function CloudAssessmentWorkspace() {
  const [term, setTerm] = useState<TermRow | null>(null);
  const [classes, setClasses] = useState<ClassRow[]>([]);
  const [levels, setLevels] = useState<LevelRow[]>([]);
  const [loadingContext, setLoadingContext] = useState(true);
  const [contextError, setContextError] = useState<string | null>(null);

  const [classId, setClassId] = useState("");
  const [session, setSession] = useState<AssessmentSessionRow | null>(null);
  const [subjects, setSubjects] = useState<SubjectRow[]>([]);
  const [subjectId, setSubjectId] = useState("");
  const [students, setStudents] = useState<StudentRow[]>([]);
  const [scores, setScores] = useState<Map<string, { sba: number | null; exam: number | null }>>(new Map());

  const [learningAreas, setLearningAreas] = useState<LearningAreaRow[]>([]);
  const [learningAreaId, setLearningAreaId] = useState("");
  const [skills, setSkills] = useState<SkillRow[]>([]);
  const [skillId, setSkillId] = useState("");
  const [ratings, setRatings] = useState<Map<string, { rating: SkillRating | null; comment: string | null }>>(
    new Map()
  );
  // Item 10 of the KG redesign: which official skills a teacher has
  // chosen to leave off THIS class's report card this term - map of
  // skillId -> isIncluded. A skill with no entry here is included by
  // default (see CloudSkillSelectionService/report_skill_selection).
  const [skillSelection, setSkillSelection] = useState<Map<string, boolean>>(new Map());
  const [skillSelectionBusy, setSkillSelectionBusy] = useState<string | null>(null);
  // Only the skills ticked under "Report skills" can be rated this term.
  const visibleSkills = skills.filter((s) => skillSelection.get(s.id) ?? true);
  useEffect(() => {
    setSkillId((current) =>
      skills.some((s) => s.id === current && (skillSelection.get(s.id) ?? true))
        ? current
        : skills.find((s) => skillSelection.get(s.id) ?? true)?.id ?? ""
    );
  }, [skills, skillSelection]);

  const [loadingClass, setLoadingClass] = useState(false);
  const [classError, setClassError] = useState<string | null>(null);
  const [statusBusy, setStatusBusy] = useState(false);
  const [savingKey, setSavingKey] = useState<string | null>(null);

  const { profile } = useCloudAuth();
  const [sheetOpen, setSheetOpen] = useState(false);
  const [schoolName, setSchoolName] = useState("School");
  useEffect(() => {
    CloudSchoolService.getProfile()
      .then((sc) => setSchoolName(((sc as unknown as { name?: string } | null)?.name ?? "School") || "School"))
      .catch(() => {});
  }, []);

  function applySavedMarks(marks: SavedMark[]) {
    setScores((prev) => {
      const next = new Map(prev);
      for (const m of marks) {
        const key = `${m.studentId}:${m.subjectId}`;
        const cur = next.get(key) ?? { sba: null, exam: null };
        next.set(key, { sba: m.sba ?? cur.sba, exam: m.exam ?? cur.exam });
      }
      return next;
    });
  }

  useEffect(() => {
    let cancelled = false;
    Promise.all([CloudTermService.getActive(profile?.school_id), CloudClassService.list(undefined, profile?.school_id), CloudLevelService.list(profile?.school_id)])
      .then(([activeTerm, classRows, levelRows]) => {
        if (cancelled) return;
        setTerm(activeTerm);
        setClasses(CloudClassService.forRole(classRows, profile));
        setLevels(levelRows);
      })
      .catch((err) => !cancelled && setContextError(err instanceof Error ? err.message : "Could not load setup data."))
      .finally(() => !cancelled && setLoadingContext(false));
    return () => {
      cancelled = true;
    };
  }, []);

  const selectedClass = useMemo(() => classes.find((c) => c.id === classId) ?? null, [classes, classId]);
  const selectedLevel = useMemo(
    () => levels.find((l) => l.id === selectedClass?.level_id) ?? null,
    [levels, selectedClass]
  );
  const isScoredLevel = selectedLevel?.assessment_mode === "scored";
  const isSkillLevel = selectedLevel?.assessment_mode === "skill-checklist";

  useEffect(() => {
    if (!classId || !term || !selectedLevel) {
      setSession(null);
      setSubjects([]);
      setSubjectId("");
      setStudents([]);
      setScores(new Map());
      setLearningAreas([]);
      setLearningAreaId("");
      setSkills([]);
      setSkillId("");
      setRatings(new Map());
      return;
    }
    let cancelled = false;
    setLoadingClass(true);
    setClassError(null);

    // Load only this class: the roster first (small), then just those
    // learners and their marks - not the whole school's students/scores.
    const rosterPromise = Promise.all([
      CloudAssessmentSessionService.getOrCreate(classId, term.id),
      CloudEnrollmentService.getRoster(term.id, classId),
    ]).then(async ([sessionRow, roster]) => {
      const ids = roster.map((e) => e.student_id);
      const classStudents = await CloudStudentService.listByIds(ids);
      return [sessionRow, roster, classStudents] as const;
    });

    if (isScoredLevel) {
      const scoresPromise = CloudEnrollmentService.getRoster(term.id, classId).then((r) =>
        CloudScoreRecordService.getForStudents(
          term.id,
          r.map((e) => e.student_id)
        )
      );
      Promise.all([rosterPromise, CloudSubjectService.listForLevel(selectedLevel.id), scoresPromise])
        .then(async ([[sessionRow, roster, allStudents], subjectRows, allScores]) => {
          if (cancelled) return;
          setSession(sessionRow);
          setSubjects(subjectRows);
          setSubjectId((current) => (subjectRows.some((s) => s.id === current) ? current : subjectRows[0]?.id ?? ""));
          setLearningAreas([]);
          setLearningAreaId("");
          setSkills([]);
          setSkillId("");
          setRatings(new Map());

          const studentIds = roster.map((e) => e.student_id);
          const rosterStudents = allStudents
            .filter((s) => studentIds.includes(s.id))
            .sort((a, b) => fullNameOf(a).localeCompare(fullNameOf(b)));
          if (cancelled) return;
          setStudents(rosterStudents);

          const scoreMap = new Map<string, { sba: number | null; exam: number | null }>();
          for (const rec of allScores) {
            if (!studentIds.includes(rec.student_id)) continue;
            scoreMap.set(`${rec.student_id}:${rec.subject_id}`, { sba: rec.sba_score, exam: rec.exam_score });
          }
          setScores(scoreMap);
        })
        .catch((err) => !cancelled && setClassError(err instanceof Error ? err.message : "Could not load this class."))
        .finally(() => !cancelled && setLoadingClass(false));
    } else if (isSkillLevel) {
      const ratingsPromise = CloudEnrollmentService.getRoster(term.id, classId).then((r) =>
        CloudSkillAssessmentService.getForStudents(
          term.id,
          r.map((e) => e.student_id)
        )
      );
      Promise.all([
        rosterPromise,
        CloudLearningAreaService.listForLevel(selectedLevel.id),
        ratingsPromise,
        CloudSkillSelectionService.listForClassTerm(classId, term.id),
      ])
        .then(async ([[sessionRow, roster, allStudents], areaRows, allRatings, selectionRows]) => {
          if (cancelled) return;
          setSession(sessionRow);
          setSubjects([]);
          setSubjectId("");
          setScores(new Map());
          setLearningAreas(areaRows);
          setLearningAreaId((current) => (areaRows.some((a) => a.id === current) ? current : areaRows[0]?.id ?? ""));

          const studentIds = roster.map((e) => e.student_id);
          const rosterStudents = allStudents
            .filter((s) => studentIds.includes(s.id))
            .sort((a, b) => fullNameOf(a).localeCompare(fullNameOf(b)));
          if (cancelled) return;
          setStudents(rosterStudents);

          const ratingMap = new Map<string, { rating: SkillRating | null; comment: string | null }>();
          for (const rec of allRatings) {
            if (!studentIds.includes(rec.student_id)) continue;
            ratingMap.set(`${rec.student_id}:${rec.skill_id}`, { rating: rec.rating, comment: rec.comment });
          }
          setRatings(ratingMap);

          const selectionMap = new Map<string, boolean>();
          for (const row of selectionRows) selectionMap.set(row.skill_id, row.is_included);
          setSkillSelection(selectionMap);
        })
        .catch((err) => !cancelled && setClassError(err instanceof Error ? err.message : "Could not load this class."))
        .finally(() => !cancelled && setLoadingClass(false));
    } else {
      setLoadingClass(false);
    }

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [classId, term, selectedLevel, isScoredLevel, isSkillLevel]);

  // Skills cascade from the chosen learning area - loaded separately so
  // switching learning areas doesn't have to re-fetch the whole roster.
  useEffect(() => {
    if (!isSkillLevel || !selectedLevel || !learningAreaId) {
      setSkills([]);
      setSkillId("");
      return;
    }
    let cancelled = false;
    CloudSkillService.listForLevelAndArea(selectedLevel.id, learningAreaId)
      .then((rows) => {
        if (cancelled) return;
        setSkills(rows);
        setSkillId((current) => (rows.some((s) => s.id === current) ? current : rows[0]?.id ?? ""));
      })
      .catch((err) => !cancelled && setClassError(err instanceof Error ? err.message : "Could not load skills."));
    return () => {
      cancelled = true;
    };
  }, [isSkillLevel, selectedLevel, learningAreaId]);

  // "Save all marks": a second assurance on top of the automatic save. Reads every box on the screen, saves anything
  // not yet saved, then re-reads the marks from the server to confirm they are really stored.
  const marksRef = useRef<HTMLDivElement>(null);
  const [savingAll, setSavingAll] = useState(false);
  const [saveAllMsg, setSaveAllMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function saveAllMarks() {
    if (!term || !session || !subjectId || !marksRef.current) return;
    setSavingAll(true);
    setSaveAllMsg(null);
    setClassError(null);
    const inputs = Array.from(marksRef.current.querySelectorAll<HTMLInputElement>("input[data-stu]"));
    const nextScores = new Map(scores);
    let saved = 0;
    let failed = 0;
    let invalid = 0;
    for (const el of inputs) {
      const studentId = el.dataset.stu as string;
      const field = el.dataset.field as "sba" | "exam";
      const raw = el.value.trim();
      const value = raw === "" ? null : Number(raw);
      if (value !== null && (Number.isNaN(value) || value < 0 || value > 50)) {
        invalid += 1;
        el.classList.add("is-invalid");
        continue;
      }
      el.classList.remove("is-invalid");
      const key = `${studentId}:${subjectId}`;
      const previous = nextScores.get(key) ?? { sba: null, exam: null };
      if (previous[field] === value) continue;
      try {
        const updated = await CloudScoreRecordService.upsertField(
          studentId,
          term.id,
          subjectId,
          field === "sba" ? "sbaScore" : "examScore",
          value,
          session.id
        );
        nextScores.set(key, { sba: updated.sba_score, exam: updated.exam_score });
        saved += 1;
      } catch {
        failed += 1;
      }
    }
    // Confirm with the server what is actually stored.
    let mismatches = 0;
    let verified = false;
    if (failed === 0) {
      try {
        const fresh = await CloudScoreRecordService.getForStudents(term.id, students.map((x) => x.id));
        const serverMap = new Map(fresh.map((r) => [`${r.student_id}:${r.subject_id}`, { sba: r.sba_score, exam: r.exam_score }]));
        for (const el of inputs) {
          if (el.classList.contains("is-invalid")) continue;
          const raw = el.value.trim();
          const value = raw === "" ? null : Number(raw);
          const got = serverMap.get(`${el.dataset.stu}:${subjectId}`);
          if ((got ? got[el.dataset.field as "sba" | "exam"] : null) !== value) mismatches += 1;
        }
        for (const [k, v] of serverMap) nextScores.set(k, v);
        verified = true;
      } catch {
        verified = false;
      }
    }
    setScores(nextScores);
    setSavingAll(false);
    if (invalid > 0) {
      setSaveAllMsg({ ok: false, text: `${invalid} mark(s) are not a number from 0 to 50 (shown in red). Correct them and tap Save all again.` });
    } else if (failed > 0 || mismatches > 0) {
      setSaveAllMsg({
        ok: false,
        text: navigator.onLine
          ? "Some marks could not be saved. Tap Save all marks again."
          : "No internet connection - marks were not saved. Reconnect, then tap Save all marks again (do not close this page).",
      });
    } else if (!verified) {
      setSaveAllMsg({ ok: false, text: "Saved, but we could not double-check with the server. Check your connection and tap Save all marks again." });
    } else {
      setSaveAllMsg({ ok: true, text: saved > 0 ? `All marks saved and checked (${saved} updated).` : "All marks are saved and up to date." });
    }
  }

  async function handleScoreBlur(studentId: string, field: "sba" | "exam", raw: string) {
    if (!term || !session || !subjectId) return;
    const key = `${studentId}:${subjectId}`;
    const value = raw.trim() === "" ? null : Number(raw);
    if (value !== null && (Number.isNaN(value) || value < 0 || value > 50)) {
      setClassError("Scores must be a number from 0 to 50.");
      return;
    }
    const previous = scores.get(key) ?? { sba: null, exam: null };
    if (previous[field] === value) return;

    setSavingKey(`${key}:${field}`);
    setClassError(null);
    try {
      const updated = await CloudScoreRecordService.upsertField(
        studentId,
        term.id,
        subjectId,
        field === "sba" ? "sbaScore" : "examScore",
        value,
        session.id
      );
      setScores((prev) => {
        const next = new Map(prev);
        next.set(key, { sba: updated.sba_score, exam: updated.exam_score });
        return next;
      });
    } catch (err) {
      setClassError(err instanceof Error ? err.message : "Could not save this score.");
    } finally {
      setSavingKey(null);
    }
  }

  async function saveSkillRating(studentId: string, rating: SkillRating | null, comment: string | null) {
    if (!term || !session || !skillId) return;
    const key = `${studentId}:${skillId}`;
    setSavingKey(`${key}:rating`);
    setClassError(null);
    try {
      const updated = await CloudSkillAssessmentService.upsertRating(
        studentId,
        term.id,
        skillId,
        rating,
        comment,
        session.id
      );
      setRatings((prev) => {
        const next = new Map(prev);
        next.set(key, { rating: updated.rating, comment: updated.comment });
        return next;
      });
    } catch (err) {
      setClassError(err instanceof Error ? err.message : "Could not save this rating.");
    } finally {
      setSavingKey(null);
    }
  }

  async function toggleSkillIncluded(skillIdToToggle: string, nextIncluded: boolean) {
    if (!classId || !term) return;
    setSkillSelectionBusy(skillIdToToggle);
    setClassError(null);
    try {
      await CloudSkillSelectionService.setIncluded(classId, term.id, skillIdToToggle, nextIncluded);
      setSkillSelection((prev) => {
        const next = new Map(prev);
        next.set(skillIdToToggle, nextIncluded);
        return next;
      });
    } catch (err) {
      setClassError(err instanceof Error ? err.message : "Could not update this skill's report visibility.");
    } finally {
      setSkillSelectionBusy(null);
    }
  }

  function handleRatingSelect(studentId: string, raw: string) {
    const key = `${studentId}:${skillId}`;
    const existing = ratings.get(key) ?? { rating: null, comment: null };
    const rating = (raw === "" ? null : raw) as SkillRating | null;
    if (existing.rating === rating) return;
    // Item 12 of the KG redesign: Gold/Silver/Bronze each have a
    // standard quick-fill comment. Applied whenever the comment cell
    // is empty OR still holds a previous auto-fill (KNOWN_DEFAULT_
    // COMMENTS) - so correcting a mis-picked rating (Gold -> Silver,
    // say) updates the comment to match instead of leaving the old
    // rating's default behind. A comment the teacher actually typed
    // themselves is never touched.
    const existingIsBlankOrDefault =
      !existing.comment || existing.comment.trim() === "" || KNOWN_DEFAULT_COMMENTS.has(existing.comment.trim());
    // X (not assessed) and O (absent) have no default comment of their
    // own - if the cell only held a leftover default from an earlier
    // G/S/B pick, clear it rather than show it next to "Not assessed"/
    // "Absent" on the printed report.
    const comment = existingIsBlankOrDefault
      ? DEFAULT_SKILL_COMMENT[rating ?? ""] ?? null
      : existing.comment;
    void saveSkillRating(studentId, rating, comment);
  }

  function handleCommentBlur(studentId: string, raw: string) {
    const key = `${studentId}:${skillId}`;
    const existing = ratings.get(key) ?? { rating: null, comment: null };
    const comment = raw.trim() === "" ? null : raw.trim();
    if (existing.comment === comment) return;
    void saveSkillRating(studentId, existing.rating, comment);
  }

  async function handleStatusChange(newStatus: AssessmentSessionStatus) {
    if (!session) return;
    setStatusBusy(true);
    setClassError(null);
    try {
      const updated = await CloudAssessmentSessionService.changeStatus(session.id, session.status, newStatus);
      setSession(updated);
    } catch (err) {
      setClassError(err instanceof Error ? err.message : "Could not change the assessment status.");
    } finally {
      setStatusBusy(false);
    }
  }

  if (loadingContext) return <p className="text-muted">Loading…</p>;
  if (contextError) return <div className="alert alert-danger">{contextError}</div>;
  if (!term) {
    return <div className="alert alert-warning">Your school doesn't have an active term set up yet.</div>;
  }

  const editable = session?.status === "DRAFT";

  return (
    <div>
      <h1 className="h4 mb-1">Assessment entry</h1>
      <p className="text-muted mb-4">{term.term_name}</p>

      {sheetOpen && session && selectedClass && isScoredLevel && (
        <ScoreSheetDialog
          sessionId={session.id}
          sheet={{
            school: schoolName,
            className: selectedClass.name,
            termName: term.term_name,
            classId: selectedClass.id,
            termId: term.id,
            subjects: subjects.map((x) => ({ id: x.id, name: x.name })),
            learners: students.map((x) => ({ id: x.id, code: x.student_id, name: fullNameOf(x) })),
            existing: scores,
          }}
          onClose={() => setSheetOpen(false)}
          onSaved={applySavedMarks}
        />
      )}

      <div className="actrs-card p-3 mb-4">
        <div className="row g-3 align-items-end">
          <div className="col-md-5">
            <label className="form-label small">Class</label>
            <select className="form-select" value={classId} onChange={(e) => setClassId(e.target.value)}>
              <option value="">Select a class…</option>
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          {isSkillLevel ? (
            <>
              <div className="col-md-4">
                <label className="form-label small">Learning area</label>
                <select
                  className="form-select"
                  value={learningAreaId}
                  onChange={(e) => setLearningAreaId(e.target.value)}
                  disabled={learningAreas.length === 0}
                >
                  {learningAreas.length === 0 && <option value="">No learning areas for this level</option>}
                  {learningAreas.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="col-md-3">
                <label className="form-label small">Skill</label>
                <select
                  className="form-select"
                  value={skillId}
                  onChange={(e) => setSkillId(e.target.value)}
                  disabled={visibleSkills.length === 0}
                >
                  {skills.length === 0 && <option value="">No skills</option>}
                  {skills.length > 0 && visibleSkills.length === 0 && (
                    <option value="">Tick a skill below first</option>
                  )}
                  {visibleSkills.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.serial_number != null ? `${s.serial_number}. ` : ""}
                      {s.description}
                    </option>
                  ))}
                </select>
              </div>
            </>
          ) : (
            <div className="col-md-5">
              <label className="form-label small">Subject</label>
              <select
                className="form-select"
                value={subjectId}
                onChange={(e) => setSubjectId(e.target.value)}
                disabled={!isScoredLevel || subjects.length === 0}
              >
                {subjects.length === 0 && <option value="">No subjects for this level</option>}
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      </div>

      {classId && isSkillLevel && learningAreaId && skills.length > 0 && (
        <div className="actrs-card p-3 mb-4">
          <h2 className="h6 fw-bold mb-1">
            Report skills - {learningAreas.find((a) => a.id === learningAreaId)?.name ?? "this learning area"}
          </h2>
          <p className="text-muted small mb-2">
            Uncheck a skill to leave it off {selectedClass?.name ?? "this class"}'s report cards this term - it
            stays available here for rating either way. Everything is checked (shown) by default. Switch learning
            areas above to manage another area's skills.
          </p>
          <div className="d-flex flex-column gap-1">
            {skills.map((s) => {
              const included = skillSelection.get(s.id) ?? true;
              return (
                <label key={s.id} className="form-check d-flex align-items-start gap-2 mb-0">
                  <input
                    type="checkbox"
                    className="form-check-input mt-1"
                    checked={included}
                    disabled={skillSelectionBusy === s.id}
                    onChange={(e) => toggleSkillIncluded(s.id, e.target.checked)}
                  />
                  <span className="form-check-label small">
                    {s.serial_number != null ? `${s.serial_number}. ` : ""}
                    {s.description}
                  </span>
                </label>
              );
            })}
          </div>
        </div>
      )}

      {classId && isScoredLevel && (
        <>
          {classError && <div className="alert alert-danger">{classError}</div>}

          {session && (
            <div className="actrs-card p-3 mb-4 d-flex align-items-center justify-content-between flex-wrap gap-3">
              <div className="d-flex align-items-center gap-2">
                <span className="text-muted small">Assessment status:</span>
                <span className={`badge ${STATUS_BADGE[session.status]}`}>{STATUS_LABEL[session.status]}</span>
              </div>
              <div className="d-flex gap-2">
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={students.length === 0 || subjects.length === 0 || !editable || savingAll}
                  onClick={saveAllMarks}
                >
                  <i className="bi bi-save me-1" />
                  {savingAll ? "Saving…" : "Save all marks"}
                </button>
                <button
                  type="button"
                  className="btn btn-success btn-sm"
                  disabled={students.length === 0 || subjects.length === 0 || !editable}
                  onClick={() => setSheetOpen(true)}
                >
                  <i className="bi bi-file-earmark-excel me-1" />
                  Excel score sheet
                </button>
                <button
                  type="button"
                  className="btn btn-outline-secondary btn-sm"
                  disabled={students.length === 0}
                  onClick={() => {
                    const subjectName = subjects.find((s) => s.id === subjectId)?.name ?? "subject";
                    downloadCsv(
                      `${selectedClass?.name ?? "class"}-${subjectName}-scores.csv`,
                      ["Student ID", "Student name", "SBA (50)", "Exam (50)"],
                      students.map((student) => {
                        const cell = scores.get(`${student.id}:${subjectId}`) ?? { sba: null, exam: null };
                        return [student.student_id, fullNameOf(student), cell.sba ?? "", cell.exam ?? ""];
                      })
                    );
                  }}
                >
                  <i className="bi bi-download me-1" />
                  Export CSV
                </button>
                {CloudAssessmentSessionService.nextStatusOptions(session.status).map((next) => (
                  <button
                    key={next}
                    className={`btn btn-sm ${next === "DRAFT" ? "btn-outline-secondary" : "btn-primary"}`}
                    disabled={statusBusy}
                    onClick={() => handleStatusChange(next)}
                  >
                    {next === "DRAFT" ? "Reopen to draft" : `Mark as ${STATUS_LABEL[next]}`}
                  </button>
                ))}
              </div>
            </div>
          )}

          {!editable && session && (
            <div className="alert alert-warning py-2 small">
              Scores are locked while this assessment is {STATUS_LABEL[session.status].toLowerCase()}. Reopen it to
              draft to make changes.
            </div>
          )}

          {saveAllMsg && (
            <div className={`alert ${saveAllMsg.ok ? "alert-success" : "alert-danger"} py-2 small`}>{saveAllMsg.text}</div>
          )}

          <div className="actrs-card p-0" ref={marksRef}>
            <div className="table-responsive">
              <table className="table table-hover align-middle mb-0">
                <thead>
                  <tr>
                    <th>Student</th>
                    <th style={{ width: 140 }}>SBA (50)</th>
                    <th style={{ width: 140 }}>Exam (50)</th>
                  </tr>
                </thead>
                <tbody>
                  {loadingClass && (
                    <tr>
                      <td colSpan={3} className="text-center text-muted py-4">
                        Loading…
                      </td>
                    </tr>
                  )}
                  {!loadingClass && students.length === 0 && (
                    <tr>
                      <td colSpan={3} className="text-center text-muted py-4">
                        No students are currently enrolled in this class for this term.
                      </td>
                    </tr>
                  )}
                  {!loadingClass &&
                    students.map((student) => {
                      const key = `${student.id}:${subjectId}`;
                      const cell = scores.get(key) ?? { sba: null, exam: null };
                      return (
                        <tr key={student.id}>
                          <td className="fw-medium">{fullNameOf(student)}</td>
                          <td>
                            <input
                              type="number"
                              min={0}
                              max={50}
                              className="form-control form-control-sm"
                              defaultValue={cell.sba ?? ""}
                              key={`${key}:sba:${cell.sba}`}
                              data-stu={student.id}
                              data-field="sba"
                              disabled={!editable || !subjectId}
                              onBlur={(e) => handleScoreBlur(student.id, "sba", e.target.value)}
                            />
                          </td>
                          <td>
                            <input
                              type="number"
                              min={0}
                              max={50}
                              className="form-control form-control-sm"
                              defaultValue={cell.exam ?? ""}
                              key={`${key}:exam:${cell.exam}`}
                              data-stu={student.id}
                              data-field="exam"
                              disabled={!editable || !subjectId}
                              onBlur={(e) => handleScoreBlur(student.id, "exam", e.target.value)}
                            />
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
          </div>
          {savingKey && <p className="text-muted small mt-2 mb-0">Saving…</p>}
          {students.length > 0 && editable && (
            <button type="button" className="btn btn-primary mt-3" disabled={savingAll || !subjectId} onClick={saveAllMarks}>
              <i className="bi bi-save me-1" />
              {savingAll ? "Saving…" : "Save all marks"}
            </button>
          )}
        </>
      )}

      {classId && isSkillLevel && (
        <>
          {classError && <div className="alert alert-danger">{classError}</div>}

          {session && (
            <div className="actrs-card p-3 mb-4 d-flex align-items-center justify-content-between flex-wrap gap-3">
              <div className="d-flex align-items-center gap-2">
                <span className="text-muted small">Assessment status:</span>
                <span className={`badge ${STATUS_BADGE[session.status]}`}>{STATUS_LABEL[session.status]}</span>
              </div>
              <div className="d-flex gap-2">
                <button
                  type="button"
                  className="btn btn-outline-secondary btn-sm"
                  disabled={students.length === 0}
                  onClick={() => {
                    const skillName = skills.find((s) => s.id === skillId)?.description ?? "skill";
                    downloadCsv(
                      `${selectedClass?.name ?? "class"}-${skillName}-ratings.csv`,
                      ["Student ID", "Student name", "Rating", "Comment"],
                      students.map((student) => {
                        const cell = ratings.get(`${student.id}:${skillId}`) ?? { rating: null, comment: null };
                        return [student.student_id, fullNameOf(student), cell.rating ?? "", cell.comment ?? ""];
                      })
                    );
                  }}
                >
                  <i className="bi bi-download me-1" />
                  Export CSV
                </button>
                {CloudAssessmentSessionService.nextStatusOptions(session.status).map((next) => (
                  <button
                    key={next}
                    className={`btn btn-sm ${next === "DRAFT" ? "btn-outline-secondary" : "btn-primary"}`}
                    disabled={statusBusy}
                    onClick={() => handleStatusChange(next)}
                  >
                    {next === "DRAFT" ? "Reopen to draft" : `Mark as ${STATUS_LABEL[next]}`}
                  </button>
                ))}
              </div>
            </div>
          )}

          {!editable && session && (
            <div className="alert alert-warning py-2 small">
              Ratings are locked while this assessment is {STATUS_LABEL[session.status].toLowerCase()}. Reopen it to
              draft to make changes.
            </div>
          )}

          <div className="actrs-card p-0">
            <div className="table-responsive">
              <table className="table table-hover align-middle mb-0">
                <thead>
                  <tr>
                    <th>Student</th>
                    <th style={{ width: 220 }}>Rating</th>
                    <th>Comment</th>
                  </tr>
                </thead>
                <tbody>
                  {loadingClass && (
                    <tr>
                      <td colSpan={3} className="text-center text-muted py-4">
                        Loading…
                      </td>
                    </tr>
                  )}
                  {!loadingClass && students.length === 0 && (
                    <tr>
                      <td colSpan={3} className="text-center text-muted py-4">
                        No students are currently enrolled in this class for this term.
                      </td>
                    </tr>
                  )}
                  {!loadingClass && students.length > 0 && !skillId && (
                    <tr>
                      <td colSpan={3} className="text-center text-muted py-4">
                        {skills.length > 0 && visibleSkills.length === 0
                          ? "No skill is ticked for this term. Tick at least one skill under Report skills above to assess it."
                          : "Select a learning area and skill above to enter ratings."}
                      </td>
                    </tr>
                  )}
                  {!loadingClass &&
                    skillId &&
                    students.map((student) => {
                      const key = `${student.id}:${skillId}`;
                      const cell = ratings.get(key) ?? { rating: null, comment: null };
                      return (
                        <tr key={student.id}>
                          <td className="fw-medium">{fullNameOf(student)}</td>
                          <td>
                            <select
                              className="form-select form-select-sm"
                              defaultValue={cell.rating ?? ""}
                              key={`${key}:rating:${cell.rating}`}
                              disabled={!editable}
                              onChange={(e) => handleRatingSelect(student.id, e.target.value)}
                            >
                              <option value="">Not rated</option>
                              <option value="G">G — Gold (exceeds expectation)</option>
                              <option value="S">S — Silver (meets expectation)</option>
                              <option value="B">B — Bronze (approaching expectation)</option>
                              <option value="X">X — Not assessed</option>
                              <option value="O">O — Absent</option>
                            </select>
                          </td>
                          <td>
                            <input
                              type="text"
                              className="form-control form-control-sm"
                              defaultValue={cell.comment ?? ""}
                              key={`${key}:comment:${cell.comment}`}
                              disabled={!editable}
                              onBlur={(e) => handleCommentBlur(student.id, e.target.value)}
                            />
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
          </div>
          {savingKey && <p className="text-muted small mt-2 mb-0">Saving…</p>}
        </>
      )}
    </div>
  );
}
