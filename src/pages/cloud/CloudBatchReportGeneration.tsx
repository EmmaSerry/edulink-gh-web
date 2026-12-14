import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import JSZip from "jszip";
import { useCloudAuth } from "@contexts/CloudAuthContext";
import { CloudTermService } from "@services/cloud/TermService";
import { CloudClassService } from "@services/cloud/ClassService";
import { CloudTemplateSettingsService } from "@services/cloud/TemplateSettingsService";
import { CloudReportGenerationService } from "@services/cloud/ReportGenerationService";
import { BatchReportService, type BatchItem, type BatchFailure, type ClassPlan, type EntryStatus } from "@services/cloud/BatchReportService";
import { ReportBillingService, type LockState } from "@services/cloud/ReportBillingService";
import { generatePdfFromPages, sanitizeFileNamePart, downloadBlob } from "@services/cloud/PdfService";
import { ReportLockShield } from "@components/ReportLockShield";
import { withVerification } from "@/lib/reportVerify";
import { loadFeeBlocks, withFees } from "@/lib/reportFees";
import { ReportPrintSurface } from "@reporting/ReportPrintSurface";
import type { TemplateSettings } from "@models/TemplateSettings";
import type { TermRow, ClassRow } from "@/types/database";

interface Job {
  items: BatchItem[];
  mode: "single" | "zip";
}

/**
 * Whole-class reports.
 *
 * Generation is now quick: everything is checked and saved in one pass
 * (see BatchReportService) and NO PDF files are rendered up front. When it
 * finishes, the first learner's report is shown open on screen - free, if the
 * class's one free report has not been used. Everyone else appears below as a
 * PDF card: unlocked cards can be viewed or downloaded, locked cards show
 * "Pay to unlock". A PDF is only built at the moment someone asks for it.
 *
 * Two ways to generate: the whole class, or "Choose learners" (tick or untick
 * each learner, with the entry status shown). Every report that is generated
 * - including the one shown on screen as the preview - is counted for payment.
 * Nothing is free; learners who are skipped or not selected are not counted.
 */

const STATUS_LABEL: Record<EntryStatus, string> = {
  DRAFT: "Draft",
  COMPLETED: "Completed",
  VERIFIED: "Verified",
  FINALIZED: "Finalized",
};
const STATUS_BADGE: Record<EntryStatus, string> = {
  DRAFT: "text-bg-secondary",
  COMPLETED: "text-bg-info",
  VERIFIED: "text-bg-primary",
  FINALIZED: "text-bg-success",
};

export function CloudBatchReportGeneration() {
  const { profile } = useCloudAuth();

  const [term, setTerm] = useState<TermRow | null>(null);
  const [classes, setClasses] = useState<ClassRow[]>([]);
  const [templateSettings, setTemplateSettings] = useState<TemplateSettings | null>(null);
  const [loadingContext, setLoadingContext] = useState(true);
  const [contextError, setContextError] = useState<string | null>(null);

  const [classId, setClassId] = useState("");
  const [generating, setGenerating] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [generateError, setGenerateError] = useState<string | null>(null);
  const [items, setItems] = useState<BatchItem[]>([]);
  const [failed, setFailed] = useState<BatchFailure[]>([]);
  const [hasRun, setHasRun] = useState(false);
  const [lock, setLock] = useState<LockState | null>(null);
  const [mode, setMode] = useState<"class" | "choose">("class");
  const [plan, setPlan] = useState<ClassPlan | null>(null);
  const [planLoading, setPlanLoading] = useState(false);
  const [planError, setPlanError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [viewId, setViewId] = useState<string | null>(null);

  const [job, setJob] = useState<Job | null>(null);
  const [jobIndex, setJobIndex] = useState(0);
  const [jobError, setJobError] = useState<string | null>(null);
  const partsRef = useRef(new Map<string, Blob>());

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      CloudTermService.getActive(profile?.school_id),
      CloudClassService.list(undefined, profile?.school_id),
      profile?.school_id ? CloudTemplateSettingsService.get(profile.school_id) : Promise.resolve(null),
    ])
      .then(([activeTerm, classRows, settings]) => {
        if (cancelled) return;
        setTerm(activeTerm);
        setClasses(CloudClassService.forRole(classRows, profile));
        setTemplateSettings(settings);
      })
      .catch((err) => !cancelled && setContextError(err instanceof Error ? err.message : "Could not load setup data."))
      .finally(() => !cancelled && setLoadingContext(false));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    setItems([]);
    setFailed([]);
    setHasRun(false);
    setGenerateError(null);
    setViewId(null);
    setJob(null);
    setJobError(null);
    setPlan(null);
    setPlanError(null);
    setSelected(new Set());
  }, [classId]);

  // "Choose learners": load the class list with each learner's status.
  const loadPlan = useCallback(async () => {
    if (!classId || !term) return;
    setPlanLoading(true);
    setPlanError(null);
    try {
      const p = await BatchReportService.loadPlan(classId, term.id);
      setPlan(p);
      setSelected(new Set(p.rows.filter((r) => r.issues.length === 0 && p.classIssues.length === 0).map((r) => r.studentId)));
    } catch (err) {
      setPlanError(err instanceof Error ? err.message : "Could not load this class.");
    } finally {
      setPlanLoading(false);
    }
  }, [classId, term]);

  useEffect(() => {
    if (mode === "choose" && classId && !plan && !planLoading) void loadPlan();
  }, [mode, classId, plan, planLoading, loadPlan]);

  // Price per report, so the cost can be shown before and after generating.
  useEffect(() => {
    if (!term) return;
    ReportBillingService.getLockState(term.id).then(setLock).catch(() => undefined);
  }, [term]);

  const selectedClass = useMemo(() => classes.find((c) => c.id === classId) ?? null, [classes, classId]);

  const isLocked = useCallback((id: string) => (lock ? lock.isLocked(id) : false), [lock]);
  const unlockedItems = useMemo(() => items.filter((i) => !isLocked(i.studentId)), [items, isLocked]);
  const lockedItems = useMemo(() => items.filter((i) => isLocked(i.studentId)), [items, isLocked]);
  // The report shown on screen: the one picked, else the first generated one
  // (the preview). Locked previews are shown behind the unpaid watermark.
  const viewItem = useMemo(
    () => items.find((i) => i.studentId === viewId && !isLocked(i.studentId)) ?? items[0] ?? null,
    [items, viewId, isLocked]
  );
  const viewLocked = !!viewItem && isLocked(viewItem.studentId);
  const payableCount = lockedItems.length;

  async function handleGenerate() {
    if (!classId || !term) return;
    const only = mode === "choose" ? [...selected] : undefined;
    if (only && only.length === 0) return;
    setGenerating(true);
    setGenerateError(null);
    setProgress({ done: 0, total: 0 });
    try {
      const out = await BatchReportService.generateClass(classId, term.id, (done, total) => setProgress({ done, total }), only);
      const lockState: LockState | null = await ReportBillingService.getLockState(term.id).catch(() => null);
      // the printed QR code needs the report's own verification code
      // the printed card also carries the latest school fees (private schools)
      const feeBlocks = await loadFeeBlocks(term.id, out.items.map((i) => i.studentId));
      setItems(
        out.items.map((i) => ({
          ...i,
          snapshot: withFees(withVerification(i.snapshot, (i.report as { verify_code?: string | null }).verify_code), feeBlocks[i.studentId]),
        }))
      );
      setFailed(out.failed);
      setLock(lockState);
      setViewId(null);
      setHasRun(true);
    } catch (err) {
      setGenerateError(err instanceof Error ? err.message : "Could not generate reports for this class.");
    } finally {
      setGenerating(false);
    }
  }

  function toggleOne(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  // ---- on-demand PDF building (one learner, or a zip of the unlocked ones) ----
  function startJob(list: BatchItem[], mode: "single" | "zip") {
    if (list.length === 0) return;
    partsRef.current = new Map();
    setJobError(null);
    setJobIndex(0);
    setJob({ items: list, mode });
  }

  const currentJobItem = job ? job.items[jobIndex] ?? null : null;

  const handleJobReady = useCallback(
    async (pageElements: HTMLElement[]) => {
      if (!job || !currentJobItem || !templateSettings || !term) return;
      try {
        if (pageElements.length === 0) throw new Error("empty");
        const blob = await generatePdfFromPages(pageElements, {
          paperSize: templateSettings.paperSize,
          orientation: templateSettings.orientation,
        });
        partsRef.current.set(currentJobItem.studentId, blob);
        void Promise.resolve(
          CloudReportGenerationService.recordExport(currentJobItem.studentId, term.id, job.mode === "zip" ? "batch" : "single")
        ).catch(() => undefined);
      } catch {
        setJobError(`Could not build ${currentJobItem.name}'s PDF - it was skipped.`);
      } finally {
        setJobIndex((i) => i + 1);
      }
    },
    [job, currentJobItem, templateSettings, term]
  );

  useEffect(() => {
    if (!job || jobIndex < job.items.length) return;
    const finished = job;
    setJob(null);
    void (async () => {
      try {
        const termName = sanitizeFileNamePart(term?.term_name ?? "term");
        if (finished.mode === "single") {
          const only = finished.items[0];
          const blob = partsRef.current.get(only.studentId);
          if (blob) downloadBlob(blob, `${sanitizeFileNamePart(only.name)}-${termName}.pdf`);
          return;
        }
        const zip = new JSZip();
        let count = 0;
        for (const item of finished.items) {
          const blob = partsRef.current.get(item.studentId);
          if (!blob) continue;
          zip.file(`${sanitizeFileNamePart(item.name)}.pdf`, blob);
          count += 1;
        }
        if (count === 0) {
          setJobError("No reports could be built.");
          return;
        }
        const zipBlob = await zip.generateAsync({ type: "blob" });
        downloadBlob(zipBlob, `${sanitizeFileNamePart(selectedClass?.name ?? "class")}-${termName}-reports.zip`);
      } catch (err) {
        setJobError(err instanceof Error ? err.message : "Could not build the download.");
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobIndex, job]);

  if (loadingContext) return <p className="text-muted">Loading…</p>;
  if (contextError) return <div className="alert alert-danger">{contextError}</div>;
  if (!term) return <div className="alert alert-warning">Your school doesn't have an active term set up yet.</div>;

  const building = job !== null;

  return (
    <div>
      <h1 className="h4 mb-1">Batch report generation</h1>
      <p className="text-muted mb-1">{term.term_name}</p>
      <p className="text-muted small mb-4">
        <Link to="/reports">← Back to single-student reports</Link>
      </p>

      <div className="actrs-card p-3 mb-4">
        <label className="form-label small">Class</label>
        <select className="form-select" value={classId} onChange={(e) => setClassId(e.target.value)} style={{ maxWidth: 420 }}>
          <option value="">Select a class…</option>
          {classes.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </div>

      {classId && (
        <div className="actrs-card p-3 mb-4">
          <div className="d-flex flex-wrap gap-3 mb-3">
            <label className="d-flex align-items-center gap-2" style={{ cursor: "pointer" }}>
              <input type="radio" name="gen-mode" checked={mode === "class"} onChange={() => setMode("class")} />
              <span>Whole class</span>
            </label>
            <label className="d-flex align-items-center gap-2" style={{ cursor: "pointer" }}>
              <input type="radio" name="gen-mode" checked={mode === "choose"} onChange={() => setMode("choose")} />
              <span>Choose learners (include or exclude)</span>
            </label>
          </div>

          {mode === "choose" && (
            <div className="mb-3">
              {planLoading && <p className="text-muted small mb-0">Loading learners...</p>}
              {planError && <div className="alert alert-danger py-2 small">{planError}</div>}
              {plan && (
                <>
                  {plan.classIssues.length > 0 && (
                    <div className="alert alert-warning py-2 small">
                      {plan.classIssues.map((m) => (
                        <div key={m}>{m}</div>
                      ))}
                      <div>Nobody in this class can be generated until this is sorted out.</div>
                    </div>
                  )}
                  <div className="d-flex flex-wrap gap-2 mb-2">
                    <button className="btn btn-sm btn-outline-primary" onClick={() => setSelected(new Set(plan.rows.map((r) => r.studentId)))}>
                      Select all
                    </button>
                    <button
                      className="btn btn-sm btn-outline-primary"
                      onClick={() => setSelected(new Set(plan.rows.filter((r) => r.issues.length === 0).map((r) => r.studentId)))}
                    >
                      Select only ready
                    </button>
                    <button className="btn btn-sm btn-outline-secondary" onClick={() => setSelected(new Set())}>
                      Clear
                    </button>
                    <button className="btn btn-sm btn-link" onClick={() => void loadPlan()} disabled={planLoading}>
                      Refresh
                    </button>
                  </div>
                  <div className="table-responsive" style={{ maxHeight: 380, overflowY: "auto" }}>
                    <table className="table table-sm align-middle mb-0">
                      <thead>
                        <tr>
                          <th style={{ width: 36 }} />
                          <th>Learner</th>
                          <th>Entry status</th>
                          <th>Ready?</th>
                        </tr>
                      </thead>
                      <tbody>
                        {plan.rows.map((r) => (
                          <tr key={r.studentId}>
                            <td>
                              <input type="checkbox" checked={selected.has(r.studentId)} onChange={() => toggleOne(r.studentId)} />
                            </td>
                            <td>
                              {r.name} <span className="text-muted small">{r.code}</span>
                            </td>
                            <td>
                              <span className={`badge ${STATUS_BADGE[r.status]}`}>{STATUS_LABEL[r.status]}</span>
                            </td>
                            <td className="small">
                              {r.issues.length === 0 ? (
                                <span className="text-success">Ready</span>
                              ) : (
                                <span className="text-muted">{r.issues[0]}</span>
                              )}
                            </td>
                          </tr>
                        ))}
                        {plan.rows.length === 0 && (
                          <tr>
                            <td colSpan={4} className="text-muted">
                              No learners in this class.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                  <p className="small mt-2 mb-0">
                    <strong>{selected.size}</strong> of {plan.rows.length} selected
                    {lock?.enforced ? (
                      <>
                        {" "}
                        - up to <strong>GHS {(selected.size * lock.price).toFixed(2)}</strong> ({selected.size} x GHS {lock.price.toFixed(2)})
                      </>
                    ) : null}
                  </p>
                </>
              )}
            </div>
          )}

          <button
            className="btn btn-primary"
            disabled={generating || building || (mode === "choose" && selected.size === 0)}
            onClick={handleGenerate}
          >
            {generating
              ? progress && progress.total > 0
                ? `Generating ${progress.done} of ${progress.total}...`
                : "Generating..."
              : mode === "choose"
                ? `Generate ${selected.size} selected report${selected.size === 1 ? "" : "s"}`
                : hasRun
                  ? "Generate again"
                  : "Generate reports for this class"}
          </button>
          <p className="text-muted small mt-2 mb-0">
            Anyone missing remarks, attendance or a finalized assessment is listed below with the reason and is not counted.
            {lock?.enforced
              ? ` You pay GHS ${lock.price.toFixed(2)} for each report that is actually generated, including the one shown as the preview.`
              : ""}
          </p>
        </div>
      )}

      {generateError && <div className="alert alert-danger">{generateError}</div>}

      {hasRun && (
        <div className="actrs-card p-3 mb-4">
          <p className="mb-1">
            <strong>{items.length}</strong> generated, <strong>{failed.length}</strong> skipped.
          </p>
          {failed.length > 0 && (
            <ul className="small text-muted mb-0 ps-3">
              {failed.map((f) => (
                <li key={f.studentId}>
                  {f.name}: {f.error}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {hasRun && lock?.enforced && payableCount > 0 && (
        <div className="alert alert-warning d-flex flex-wrap align-items-center justify-content-between gap-2">
          <div>
            <strong>{payableCount}</strong> generated report{payableCount === 1 ? "" : "s"} to pay for:{" "}
            <strong>GHS {(payableCount * lock.price).toFixed(2)}</strong> ({payableCount} x GHS {lock.price.toFixed(2)}). The
            report shown below is included.
          </div>
          <Link to="/report-fees" className="btn btn-warning btn-sm">
            <i className="bi bi-unlock me-1" />
            Pay now
          </Link>
        </div>
      )}
      {jobError && <div className="alert alert-warning py-2 small">{jobError}</div>}
      {building && job && (
        <div className="alert alert-info py-2 small">
          Building PDF {Math.min(jobIndex + 1, job.items.length)} of {job.items.length}
          {currentJobItem ? ` - ${currentJobItem.name}…` : "…"}
        </div>
      )}

      {hasRun && items.length > 0 && (
        <>
          {viewItem ? (
            <div className="actrs-card p-3 mb-4">
              <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3">
                <div>
                  <div className="fw-semibold">{viewItem.name}</div>
                  <div className="small text-muted">
                    {viewLocked ? "Preview - counted for payment, locked until paid" : lock?.enforced ? "Unlocked report" : "Report"} - shown below
                  </div>
                </div>
                <div className="d-flex gap-2">
                  <button className="btn btn-outline-secondary btn-sm" disabled={building || viewLocked} onClick={() => startJob([viewItem], "single")}>
                    <i className="bi bi-download me-1" />
                    Download PDF
                  </button>
                  {unlockedItems.length > 1 && (
                    <button className="btn btn-outline-primary btn-sm" disabled={building} onClick={() => startJob(unlockedItems, "zip")}>
                      <i className="bi bi-file-earmark-zip me-1" />
                      Download all unlocked ({unlockedItems.length}) as zip
                    </button>
                  )}
                </div>
              </div>
              {templateSettings && (
                <div className="d-flex justify-content-center" style={{ overflowX: "auto" }}>
                  {viewLocked ? (
                    <ReportLockShield>
                      <ReportPrintSurface
                        key={`view-${viewItem.studentId}`}
                        snapshots={[viewItem.snapshot]}
                        settings={templateSettings}
                        onReady={() => undefined}
                      />
                    </ReportLockShield>
                  ) : (
                    <ReportPrintSurface
                      key={`view-${viewItem.studentId}`}
                      snapshots={[viewItem.snapshot]}
                      settings={templateSettings}
                      onReady={() => undefined}
                    />
                  )}
                </div>
              )}
            </div>
          ) : null}

          <div className="actrs-card p-3 mb-4">
            <h2 className="h6 fw-bold mb-3">All reports ({items.length})</h2>
            <div className="row g-3">
              {items.map((item) => {
                const locked = isLocked(item.studentId);
                const open = viewItem?.studentId === item.studentId;
                return (
                  <div className="col-6 col-md-4 col-lg-3" key={item.studentId}>
                    <div
                      className="border rounded p-3 h-100 text-center"
                      style={{ opacity: locked ? 0.65 : 1, background: open ? "rgba(13,110,253,0.08)" : undefined }}
                    >
                      <div style={{ fontSize: "2.6rem", lineHeight: 1 }} className={locked ? "text-secondary" : "text-danger"}>
                        <i className={`bi ${locked ? "bi-file-earmark-lock2" : "bi-file-earmark-pdf"}`} />
                      </div>
                      <div className="small fw-semibold mt-2 text-truncate" title={item.name}>
                        {item.name}
                      </div>
                      {locked ? (
                        <Link to="/report-fees" className="btn btn-warning btn-sm mt-2 w-100">
                          <i className="bi bi-unlock me-1" />
                          Pay to unlock
                        </Link>
                      ) : (
                        <div className="d-flex gap-1 mt-2">
                          <button className="btn btn-outline-primary btn-sm flex-fill" disabled={open} onClick={() => setViewId(item.studentId)}>
                            {open ? "Viewing" : "View"}
                          </button>
                          <button className="btn btn-outline-secondary btn-sm flex-fill" disabled={building} onClick={() => startJob([item], "single")}>
                            <i className="bi bi-download" />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
            {lockedItems.length > 0 && lock?.enforced && (
              <p className="text-muted small mt-3 mb-0">
                {lockedItems.length} report(s) are locked: they can't be viewed or downloaded until the report fee
                (GHS {lock.price.toFixed(2)} per learner) is paid. Every generated report is counted, including the preview.
              </p>
            )}
          </div>
        </>
      )}

      {currentJobItem && templateSettings && (
        <div style={{ position: "fixed", left: -10000, top: 0 }}>
          <ReportPrintSurface
            key={`job-${currentJobItem.studentId}`}
            snapshots={[currentJobItem.snapshot]}
            settings={templateSettings}
            onReady={handleJobReady}
            hidden
          />
        </div>
      )}
    </div>
  );
}
