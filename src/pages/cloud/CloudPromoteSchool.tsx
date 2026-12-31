import { Fragment, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useCloudAuth } from "@contexts/CloudAuthContext";
import { CloudClassService } from "@services/cloud/ClassService";
import { CloudLevelService } from "@services/cloud/LevelService";
import { CloudAcademicYearService } from "@services/cloud/AcademicYearService";
import { CloudTermService } from "@services/cloud/TermService";
import { CloudPromotionService } from "@services/cloud/PromotionService";
import { SchoolPromotionService } from "@services/cloud/SchoolPromotionService";
import type { AcademicYearRow, ClassRow, LevelRow, StudentRow, TermRow } from "@/types/database";

type Mode = "term" | "promote";
const GRADUATE = "graduate";
const nameOf = (s: StudentRow) => [s.first_name, s.middle_name, s.last_name].filter(Boolean).join(" ");
const stream = (n: string) => n.replace(/\d+/g, "").replace(/basic|class|kg|jhs|primary|p\b/gi, "").trim().toLowerCase();

interface TermItem {
  term: TermRow;
  yearLabel: string;
}

/**
 * Move the whole school in one go: either to the next TERM (learners stay in their classes) or to the next
 * CLASS (new year). The admin can leave out a whole class, or individual learners, before pressing Move.
 */
export function CloudPromoteSchool() {
  const { profile } = useCloudAuth();
  const schoolId = profile?.school_id ?? null;

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [classes, setClasses] = useState<ClassRow[]>([]);
  const [levels, setLevels] = useState<LevelRow[]>([]);
  const [years, setYears] = useState<AcademicYearRow[]>([]);
  const [terms, setTerms] = useState<TermItem[]>([]);
  const [activeTerm, setActiveTerm] = useState<TermRow | null>(null);

  const [mode, setMode] = useState<Mode>("term");
  const [fromTermId, setFromTermId] = useState("");
  const [toYearId, setToYearId] = useState("");
  const [toTermId, setToTermId] = useState("");
  const [rosters, setRosters] = useState<Map<string, StudentRow[]>>(new Map());
  const [rosterLoading, setRosterLoading] = useState(false);

  const [skipClass, setSkipClass] = useState<Set<string>>(new Set());
  const [skipLearner, setSkipLearner] = useState<Set<string>>(new Set());
  const [destOf, setDestOf] = useState<Record<string, string>>({});
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [repeatOthers, setRepeatOthers] = useState(true);
  const [makeActive, setMakeActive] = useState(true);

  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState("");
  const [report, setReport] = useState<{ moved: number; left: number; problems: string[] } | null>(null);

  const levelOrder = useMemo(() => new Map(levels.map((l) => [l.id, l.sort_order])), [levels]);
  const levelName = (id: string) => levels.find((l) => l.id === id)?.name ?? "";

  /* ---------------- load school set-up ---------------- */
  useEffect(() => {
    if (!schoolId) {
      setLoading(false);
      return;
    }
    (async () => {
      try {
        const [cls, lv, yrs, act] = await Promise.all([
          CloudClassService.list(undefined, schoolId),
          CloudLevelService.list(schoolId),
          CloudAcademicYearService.list(schoolId),
          CloudTermService.getActive(schoolId),
        ]);
        const perYear = await Promise.all(yrs.map((y) => CloudTermService.list(y.id, schoolId).then((ts) => ts.map((t) => ({ term: t, yearLabel: y.label })))));
        const list = perYear.flat().sort((a, b) => b.yearLabel.localeCompare(a.yearLabel) || b.term.term_number - a.term.term_number);
        setClasses(cls.filter((c) => c.is_active !== false));
        setLevels(lv);
        setYears(yrs);
        setTerms(list);
        setActiveTerm(act);
        if (act) {
          setToYearId(act.academic_year_id);
          setToTermId(act.id);
          // start from the active term if it has learners, otherwise the latest earlier term that does
          let chosen = act.id;
          let r = await SchoolPromotionService.rosterByClass(act.id);
          if (r.size === 0) {
            for (const it of list) {
              if (it.term.id === act.id) continue;
              const rr = await SchoolPromotionService.rosterByClass(it.term.id);
              if (rr.size > 0) {
                chosen = it.term.id;
                r = rr;
                break;
              }
            }
          }
          setFromTermId(chosen);
          setRosters(r);
          const fromItem = list.find((x) => x.term.id === chosen);
          setMode(fromItem && fromItem.term.academic_year_id !== act.academic_year_id ? "promote" : "term");
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : "Could not load the school.");
      } finally {
        setLoading(false);
      }
    })();
  }, [schoolId]);

  /* destination terms for the chosen destination year */
  const destTerms = useMemo(() => terms.filter((t) => t.term.academic_year_id === toYearId), [terms, toYearId]);

  async function reloadRosters(termId: string, destTermId?: string) {
    setRosterLoading(true);
    try {
      setRosters(await SchoolPromotionService.rosterByClass(termId, destTermId));
      setSkipClass(new Set());
      setSkipLearner(new Set());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load the learners.");
    } finally {
      setRosterLoading(false);
    }
  }

  /* ---------------- rows (classes that have learners) ---------------- */
  const rows = useMemo(() => {
    return classes
      .filter((c) => (rosters.get(c.id)?.length ?? 0) > 0)
      .sort((a, b) => (levelOrder.get(a.level_id) ?? 0) - (levelOrder.get(b.level_id) ?? 0) || a.name.localeCompare(b.name, undefined, { numeric: true }));
  }, [classes, rosters, levelOrder]);

  function defaultDest(c: ClassRow, m: Mode): string {
    if (m === "term") return c.id;
    const sorted = [...levels].filter((l) => l.is_active).sort((a, b) => a.sort_order - b.sort_order);
    const i = sorted.findIndex((l) => l.id === c.level_id);
    const next = i >= 0 ? sorted[i + 1] : undefined;
    if (!next) return GRADUATE;
    const options = classes.filter((x) => x.level_id === next.id);
    if (options.length === 0) return "";
    return (options.find((o) => stream(o.name) === stream(c.name)) ?? options[0]).id;
  }

  // (re)compute the suggested destinations whenever the mode or the classes change
  useEffect(() => {
    const d: Record<string, string> = {};
    rows.forEach((c) => (d[c.id] = defaultDest(c, mode)));
    setDestOf(d);
    setRepeatOthers(mode === "promote");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, rows.length, levels.length]);

  /* ---------------- counts ---------------- */
  const included = rows.filter((c) => !skipClass.has(c.id));
  const movingIds = (c: ClassRow) => (rosters.get(c.id) ?? []).filter((s) => !skipLearner.has(s.id));
  const totalMoving = included.reduce((n, c) => n + movingIds(c).length, 0);
  const totalAll = rows.reduce((n, c) => n + (rosters.get(c.id)?.length ?? 0), 0);
  const leftBehind = totalAll - totalMoving;
  const missingDest = included.some((c) => movingIds(c).length > 0 && !destOf[c.id]);
  const sameTerm = fromTermId === toTermId;
  const fromItem = terms.find((t) => t.term.id === fromTermId);
  const toItem = terms.find((t) => t.term.id === toTermId);
  const termKey = (t?: TermItem) => (t ? `${t.yearLabel}-${String(t.term.term_number).padStart(2, "0")}` : "");
  const backward = !!fromItem && !!toItem && !sameTerm && termKey(toItem) < termKey(fromItem);
  const needsActivate = !!toItem && !!activeTerm && toItem.term.id !== activeTerm.id;
  const toLabel = toItem ? `${toItem.yearLabel} - ${toItem.term.term_name}` : "";
  const canRun = !running && totalMoving > 0 && !missingDest && !!toTermId && !!toYearId && !(mode === "term" && sameTerm);

  const toggleClass = (id: string) => setSkipClass((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const toggleLearner = (id: string) => setSkipLearner((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const toggleOpen = (id: string) => setOpen((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });

  /* ---------------- run ---------------- */
  async function run() {
    const verb = mode === "term" ? "move to the next term" : "promote to the next class";
    if (!window.confirm(`${totalMoving} learner${totalMoving === 1 ? "" : "s"} in ${included.length} class${included.length === 1 ? "" : "es"} will ${verb}.${leftBehind > 0 ? `\n${leftBehind} left out ${mode === "promote" && repeatOthers ? "will repeat their class" : "will not be moved"}.` : ""}${needsActivate && makeActive ? `\n${toLabel} will become the active term.` : ""}\n\nTheir earlier scores and records are kept in each learner's academic history. Continue?`)) return;
    setRunning(true);
    setReport(null);
    const problems: string[] = [];
    let moved = 0;
    let left = 0;
    try {
      for (let i = 0; i < rows.length; i++) {
        const c = rows[i];
        const all = rosters.get(c.id) ?? [];
        const classIn = !skipClass.has(c.id);
        const go = classIn ? all.filter((s) => !skipLearner.has(s.id)) : [];
        const stay = all.filter((s) => !go.includes(s));
        setProgress(`${c.name} (${i + 1} of ${rows.length})…`);
        const dest = destOf[c.id];
        if (go.length > 0) {
          const outcome = mode === "term" ? "TRANSFERRED" : dest === GRADUATE ? "GRADUATED" : "PROMOTED";
          const res = await CloudPromotionService.bulkPromote({
            fromClassId: c.id,
            studentIds: go.map((s) => s.id),
            outcome,
            toClassId: dest === GRADUATE ? undefined : dest,
            toAcademicYearId: dest === GRADUATE ? undefined : toYearId,
            toTermId: dest === GRADUATE ? undefined : toTermId,
          });
          res.forEach((r) => {
            if (r.ok) moved++;
            else problems.push(`${c.name} - ${nameOf(go.find((s) => s.id === r.studentId) ?? ({ first_name: r.studentId, middle_name: null, last_name: "" } as StudentRow))}: ${r.message}`);
          });
        }
        if (stay.length > 0 && mode === "promote" && repeatOthers) {
          const res = await CloudPromotionService.bulkPromote({
            fromClassId: c.id,
            studentIds: stay.map((s) => s.id),
            outcome: "REPEATED",
            toClassId: c.id,
            toAcademicYearId: toYearId,
            toTermId,
          });
          res.forEach((r) => {
            if (r.ok) left++;
            else problems.push(`${c.name} (repeat) - ${nameOf(stay.find((s) => s.id === r.studentId) ?? ({ first_name: r.studentId, middle_name: null, last_name: "" } as StudentRow))}: ${r.message}`);
          });
        }
      }
      if (needsActivate && makeActive && moved + left > 0 && toItem) {
        try {
          await CloudTermService.setActive(toItem.term.id);
          setActiveTerm(toItem.term);
        } catch (e) {
          problems.push(`Learners were moved, but ${toLabel} could not be made the active term: ${e instanceof Error ? e.message : "unknown error"}`);
        }
      }
      setReport({ moved, left, problems });
      await reloadRosters(fromTermId, toTermId);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
    } finally {
      setRunning(false);
      setProgress("");
    }
  }

  if (loading) return <p className="text-muted">Loading…</p>;
  if (error) return <div className="alert alert-danger">{error}</div>;
  if (!schoolId) return <div className="alert alert-info">This page is for a school administrator, who moves their own school's learners on.</div>;
  if (!activeTerm) return <div className="alert alert-warning">Set an active term in Settings first, then come back here.</div>;

  return (
    <div>
      <h1 className="h4 mb-1">Move learners on</h1>
      <p className="text-muted">Move the whole school at once. You can leave out a class, or single learners, before you press Move.</p>

      {report && (
        <div className={`alert ${report.problems.length ? "alert-warning" : "alert-success"}`}>
          <div className="fw-semibold">Done: {report.moved} learner{report.moved === 1 ? "" : "s"} moved{report.left > 0 ? `, ${report.left} set to repeat` : ""}.</div>
          {report.problems.length > 0 && (
            <ul className="small mb-0 mt-1">{report.problems.map((p, i) => <li key={i}>{p}</li>)}</ul>
          )}
          <div className="small mt-1">Everything from the earlier term is kept. Open a learner's <em>Academic history</em> to see it.</div>
        </div>
      )}

      <div className="row g-3 mb-3">
        {([
          ["term", "bi-arrow-right-circle", "Move to Next Term", "A new term has started in the same year. Learners stay in their classes."],
          ["promote", "bi-arrow-up-circle", "Promote to Next Class", "A new academic year. Each class moves up one level; the last class graduates."],
        ] as Array<[Mode, string, string, string]>).map(([m, icon, title, text]) => (
          <div className="col-md-6" key={m}>
            <button type="button" className={`actrs-card p-3 w-100 text-start border-2 ${mode === m ? "border-primary" : ""}`} style={{ borderStyle: "solid", borderColor: mode === m ? undefined : "transparent" }} onClick={() => setMode(m)}>
              <div className="fw-bold"><i className={`bi ${icon} me-2`} />{title}{mode === m && <span className="badge text-bg-primary ms-2">Selected</span>}</div>
              <div className="small text-muted">{text}</div>
            </button>
          </div>
        ))}
      </div>

      <div className="actrs-card p-3 mb-3">
        <div className="row g-3">
          <div className="col-md-4">
            <label className="form-label small mb-1">Moving learners FROM</label>
            <select className="form-select" value={fromTermId} onChange={(e) => { setFromTermId(e.target.value); void reloadRosters(e.target.value, toTermId); }}>
              {terms.map((t) => <option key={t.term.id} value={t.term.id}>{t.yearLabel} - {t.term.term_name}</option>)}
            </select>
          </div>
          <div className="col-md-4">
            <label className="form-label small mb-1">TO academic year</label>
            <select className="form-select" value={toYearId} onChange={(e) => { setToYearId(e.target.value); setToTermId(""); }}>
              {years.map((y) => <option key={y.id} value={y.id}>{y.label}{y.is_current ? " (current)" : ""}</option>)}
            </select>
          </div>
          <div className="col-md-4">
            <label className="form-label small mb-1">TO term</label>
            <select className="form-select" value={toTermId} onChange={(e) => { setToTermId(e.target.value); void reloadRosters(fromTermId, e.target.value); }}>
              <option value="">Choose…</option>
              {destTerms.map((t) => <option key={t.term.id} value={t.term.id}>{t.term.term_name}{t.term.id === activeTerm.id ? " (active)" : ""}</option>)}
            </select>
          </div>
        </div>
        {mode === "term" && sameTerm && <div className="text-danger small mt-2">Choose a different term to move to.</div>}
        {backward && (
          <div className="alert alert-info py-2 small mt-3 mb-0">
            You are moving learners <strong>back</strong> to an earlier term. That is fine, for example to undo a mistake. Their records are kept.
          </div>
        )}
        {needsActivate && (
          <div className="form-check mt-3">
            <input className="form-check-input" type="checkbox" id="mkact" checked={makeActive} onChange={(e) => setMakeActive(e.target.checked)} />
            <label className="form-check-label" htmlFor="mkact">Also make <strong>{toLabel || "this term"}</strong> the active term (recommended)</label>
          </div>
        )}
      </div>

      <div className="actrs-card p-0 mb-3">
        <div className="p-3 border-bottom d-flex flex-wrap justify-content-between align-items-center gap-2">
          <div className="fw-bold">Classes <span className="text-muted fw-normal small">- untick a class to leave it out, or open it to untick single learners</span></div>
          <div className="d-flex gap-2">
            <button className="btn btn-outline-secondary btn-sm" onClick={() => setSkipClass(new Set())}>Select all classes</button>
            <button className="btn btn-outline-secondary btn-sm" onClick={() => setSkipClass(new Set(rows.map((c) => c.id)))}>Select none</button>
          </div>
        </div>
        {rosterLoading ? (
          <p className="text-muted p-3 mb-0">Loading learners…</p>
        ) : rows.length === 0 ? (
          <p className="text-muted p-3 mb-0">No learners are left in the selected term. Choose another term above.</p>
        ) : (
          <div className="table-responsive">
            <table className="table align-middle mb-0">
              <thead><tr><th style={{ width: 40 }} /><th>Class</th><th className="text-center">Learners</th><th>{mode === "term" ? "Goes to (next term)" : "Goes to"}</th><th /></tr></thead>
              <tbody>
                {rows.map((c) => {
                  const all = rosters.get(c.id) ?? [];
                  const inC = !skipClass.has(c.id);
                  const n = inC ? all.filter((s) => !skipLearner.has(s.id)).length : 0;
                  return (
                    <Fragment key={c.id}>
                      <tr className={inC ? "" : "text-muted"}>
                        <td><input className="form-check-input" type="checkbox" checked={inC} onChange={() => toggleClass(c.id)} aria-label={`Include ${c.name}`} /></td>
                        <td className="fw-semibold">{c.name}<div className="small text-muted fw-normal">{levelName(c.level_id)}</div></td>
                        <td className="text-center">{n} of {all.length}</td>
                        <td style={{ minWidth: 200 }}>
                          <select className="form-select form-select-sm" disabled={!inC} value={destOf[c.id] ?? ""} onChange={(e) => setDestOf((d) => ({ ...d, [c.id]: e.target.value }))}>
                            <option value="">Choose a class…</option>
                            {mode === "promote" && <option value={GRADUATE}>Graduate (leaves the school)</option>}
                            {classes.map((x) => <option key={x.id} value={x.id}>{x.id === c.id && mode === "term" ? `${x.name} (same class)` : x.name}</option>)}
                          </select>
                        </td>
                        <td className="text-end"><button className="btn btn-link btn-sm" onClick={() => toggleOpen(c.id)}>{open.has(c.id) ? "Hide learners" : "Show learners"}</button></td>
                      </tr>
                      {open.has(c.id) && (
                        <tr>
                          <td />
                          <td colSpan={4} className="bg-body-tertiary">
                            <div className="row g-1 py-1">
                              {all.map((s) => (
                                <div className="col-md-4 col-sm-6" key={s.id}>
                                  <label className="form-check d-flex align-items-center gap-2 mb-0">
                                    <input className="form-check-input mt-0" type="checkbox" disabled={!inC} checked={inC && !skipLearner.has(s.id)} onChange={() => toggleLearner(s.id)} />
                                    <span className="small">{nameOf(s)}</span>
                                  </label>
                                </div>
                              ))}
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {mode === "promote" && leftBehind > 0 && (
        <div className="form-check mb-3">
          <input className="form-check-input" type="checkbox" id="rep" checked={repeatOthers} onChange={(e) => setRepeatOthers(e.target.checked)} />
          <label className="form-check-label" htmlFor="rep">The {leftBehind} learner{leftBehind === 1 ? "" : "s"} I left out should <strong>repeat</strong> their class in the new term</label>
        </div>
      )}
      {mode === "term" && leftBehind > 0 && (
        <p className="small text-muted">{leftBehind} learner{leftBehind === 1 ? "" : "s"} left out will not be moved (for example, learners who have left). They stay in their old term.</p>
      )}

      <div className="d-flex flex-wrap align-items-center gap-3">
        <button className="btn btn-primary btn-lg" disabled={!canRun} onClick={run}>
          {running ? "Moving…" : `${mode === "term" ? "Move" : "Promote"} ${totalMoving} learner${totalMoving === 1 ? "" : "s"}`}
        </button>
        {running && <span className="text-muted">{progress}</span>}
        {missingDest && <span className="text-danger small">Choose a destination class for each class that is ticked.</span>}
        <Link to="/settings" className="btn btn-link">Do one class at a time instead (Settings › Classes)</Link>
      </div>
    </div>
  );
}
