import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import JSZip from "jszip";
import { rest } from "@/lib/supabaseClient";
import { CloudTemplateSettingsService } from "@services/cloud/TemplateSettingsService";
import { CloudReportGenerationService } from "@services/cloud/ReportGenerationService";
import { ReportBillingService, type BillingRow } from "@services/cloud/ReportBillingService";
import { generatePdfFromPages, sanitizeFileNamePart, downloadBlob } from "@services/cloud/PdfService";
import { withVerification } from "@/lib/reportVerify";
import { loadFeeBlocks, withFees } from "@/lib/reportFees";
import { ReportPrintSurface } from "@reporting/ReportPrintSurface";
import type { ReportSnapshot } from "@reporting/ReportSnapshot.types";
import type { TemplateSettings } from "@models/TemplateSettings";
import type { TermRow } from "@/types/database";

interface ZipItem {
  studentId: string;
  name: string;
  code: string;
  className: string;
  snapshot: ReportSnapshot;
}

interface Props {
  term: TermRow;
  schoolId: string;
  rows: BillingRow[];
  price: number;
}

/** A saved report keeps a frozen copy of the term dates: show the CURRENT vacation / reopening dates. */
function withCurrentTermDates(snap: ReportSnapshot, term: TermRow): ReportSnapshot {
  if (!snap || !snap.term) return snap;
  return {
    ...snap,
    term: {
      ...snap.term,
      vacationDate: term.vacation_date ?? snap.term.vacationDate,
      reopeningDate: term.reopening_date ?? snap.term.reopeningDate,
    },
  };
}

/**
 * School admin / bursar: after reports are paid for (unlocked), download them as ONE zip, in a folder for each class.
 * Pick whole classes, or open a class and tick individual learners. Only paid / unlocked reports can be chosen; locked ones never
 * appear here. Each PDF is built on this computer, one at a time, so keep the page open until the zip downloads.
 */
export function ReportZipDownload({ term, schoolId, rows, price }: Props) {
  const [open, setOpen] = useState(false);
  const [settings, setSettings] = useState<TemplateSettings | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState("");

  const [queue, setQueue] = useState<ZipItem[] | null>(null);
  const [index, setIndex] = useState(0);
  const [stage, setStage] = useState<string | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const partsRef = useRef(new Map<string, { path: string; blob: Blob }>());
  const skippedRef = useRef<string[]>([]);

  useEffect(() => {
    if (!open || settings) return;
    CloudTemplateSettingsService.get(schoolId)
      .then(setSettings)
      .catch(() => setMessage({ ok: false, text: "Could not load your report print settings." }));
  }, [open, settings, schoolId]);

  // Reports that can be downloaded: generated and paid / unlocked (or everything, when reports are free).
  const downloadable = useMemo(
    () => rows.filter((r) => r.generated && (price <= 0 || r.status === "paid" || r.status === "free")),
    [rows, price]
  );
  const byClass = useMemo(() => {
    const m = new Map<string, { name: string; items: BillingRow[] }>();
    for (const r of downloadable) {
      const g = m.get(r.class_id) ?? { name: r.class_name, items: [] };
      g.items.push(r);
      m.set(r.class_id, g);
    }
    return [...m.entries()].sort((a, b) => a[1].name.localeCompare(b[1].name, undefined, { numeric: true }));
  }, [downloadable]);

  const q = search.trim().toLowerCase();
  const running = queue !== null;

  function toggleStudent(id: string) {
    setPicked((p) => {
      const n = new Set(p);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }
  function toggleClass(items: BillingRow[]) {
    setPicked((p) => {
      const n = new Set(p);
      const all = items.every((r) => n.has(r.student_id));
      items.forEach((r) => (all ? n.delete(r.student_id) : n.add(r.student_id)));
      return n;
    });
  }
  function toggleExpanded(classId: string) {
    setExpanded((p) => {
      const n = new Set(p);
      if (n.has(classId)) n.delete(classId);
      else n.add(classId);
      return n;
    });
  }

  async function start() {
    setMessage(null);
    skippedRef.current = [];
    partsRef.current = new Map();
    const chosen = downloadable.filter((r) => picked.has(r.student_id));
    if (chosen.length === 0) return;
    try {
      setStage("Checking which reports are paid for...");
      const lock = await ReportBillingService.getLockState(term.id);
      const allowed = chosen.filter((r) => !lock.isLocked(r.student_id));
      if (allowed.length === 0) {
        setStage(null);
        setMessage({ ok: false, text: "These reports are still locked. Pay for them first." });
        return;
      }
      const items: ZipItem[] = [];
      const CHUNK = 25;
      for (let i = 0; i < allowed.length; i += CHUNK) {
        const part = allowed.slice(i, i + CHUNK);
        setStage(`Getting reports... ${Math.min(i + CHUNK, allowed.length)} of ${allowed.length}`);
        const ids = part.map((r) => r.student_id);
        const [saved, fees] = await Promise.all([
          rest.select<{ student_id: string; snapshot_data: Record<string, unknown>; verify_code: string | null }>("generated_reports", {
            select: "student_id,snapshot_data,verify_code",
            filters: { term_id: `eq.${term.id}`, student_id: `in.(${ids.join(",")})` },
          }),
          loadFeeBlocks(term.id, ids),
        ]);
        const byStudent = new Map(saved.map((s) => [s.student_id, s]));
        for (const r of part) {
          const s = byStudent.get(r.student_id);
          if (!s?.snapshot_data) {
            skippedRef.current.push(r.student_name);
            continue;
          }
          const snap = withFees(
            withVerification(withCurrentTermDates(s.snapshot_data as unknown as ReportSnapshot, term), s.verify_code),
            fees[r.student_id]
          );
          items.push({ studentId: r.student_id, name: r.student_name, code: r.student_code, className: r.class_name, snapshot: snap });
        }
      }
      if (items.length === 0) {
        setStage(null);
        setMessage({ ok: false, text: "No saved reports were found for the chosen learners." });
        return;
      }
      items.sort((a, b) => a.className.localeCompare(b.className, undefined, { numeric: true }) || a.name.localeCompare(b.name));
      setIndex(0);
      setQueue(items);
    } catch (e) {
      setStage(null);
      setMessage({ ok: false, text: e instanceof Error ? e.message : "Could not prepare the download." });
    }
  }

  function cancel() {
    setQueue(null);
    setStage(null);
    setMessage({ ok: false, text: "Download cancelled." });
  }

  const current = queue ? queue[index] ?? null : null;

  const handleReady = useCallback(
    async (pageElements: HTMLElement[]) => {
      if (!queue || !current || !settings) return;
      try {
        if (pageElements.length === 0) throw new Error("empty");
        const blob = await generatePdfFromPages(pageElements, { paperSize: settings.paperSize, orientation: settings.orientation });
        const folder = sanitizeFileNamePart(current.className) || "Class";
        let file = sanitizeFileNamePart(current.name) || "Report";
        let path = `${folder}/${file}.pdf`;
        const taken = new Set([...partsRef.current.values()].map((p) => p.path));
        if (taken.has(path)) {
          file = `${file} (${sanitizeFileNamePart(current.code)})`;
          path = `${folder}/${file}.pdf`;
        }
        partsRef.current.set(current.studentId, { path, blob });
        void Promise.resolve(CloudReportGenerationService.recordExport(current.studentId, term.id, "batch")).catch(() => undefined);
      } catch {
        skippedRef.current.push(current.name);
      } finally {
        setIndex((i) => i + 1);
      }
    },
    [queue, current, settings, term.id]
  );

  // all built: zip, with one folder per class
  useEffect(() => {
    if (!queue || index < queue.length) return;
    const total = queue.length;
    setQueue(null);
    void (async () => {
      try {
        setStage("Creating the zip file...");
        const zip = new JSZip();
        for (const { path, blob } of partsRef.current.values()) zip.file(path, blob);
        const count = partsRef.current.size;
        if (count === 0) {
          setStage(null);
          setMessage({ ok: false, text: "No reports could be built." });
          return;
        }
        const blob = await zip.generateAsync({ type: "blob" });
        downloadBlob(blob, `${sanitizeFileNamePart(term.term_name)}-report-cards.zip`);
        const skipped = skippedRef.current;
        setStage(null);
        setMessage({
          ok: skipped.length === 0,
          text:
            skipped.length === 0
              ? `Done - ${count} report${count === 1 ? "" : "s"} downloaded in one zip, in class folders.`
              : `Downloaded ${count} of ${total}. Skipped: ${skipped.slice(0, 8).join(", ")}${skipped.length > 8 ? "..." : ""}. Try those again on their own.`,
        });
      } catch (e) {
        setStage(null);
        setMessage({ ok: false, text: e instanceof Error ? e.message : "Could not create the zip." });
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, queue]);

  if (downloadable.length === 0) return null;

  const classPicked = (items: BillingRow[]) => items.filter((r) => picked.has(r.student_id)).length;

  return (
    <div className="actrs-card p-3 mb-3">
      <div className="d-flex flex-wrap align-items-center justify-content-between gap-2">
        <div>
          <h2 className="h6 fw-bold mb-0">Download paid reports (ZIP)</h2>
          <div className="text-muted small">
            {downloadable.length} report{downloadable.length === 1 ? "" : "s"} ready to download, in {byClass.length} class{byClass.length === 1 ? "" : "es"}.
          </div>
        </div>
        <button className="btn btn-primary btn-sm" onClick={() => setOpen((o) => !o)} disabled={running}>
          {open ? "Hide" : "Choose and download"}
        </button>
      </div>

      {message && <div className={`alert ${message.ok ? "alert-success" : "alert-danger"} py-2 small mt-3 mb-0`}>{message.text}</div>}

      {open && (
        <div className="mt-3">
          <div className="d-flex flex-wrap gap-2 align-items-center mb-2">
            <button className="btn btn-sm btn-outline-primary" disabled={running} onClick={() => setPicked(new Set(downloadable.map((r) => r.student_id)))}>
              Select all classes
            </button>
            <button className="btn btn-sm btn-outline-secondary" disabled={running} onClick={() => setPicked(new Set())}>
              Clear
            </button>
            <input
              className="form-control form-control-sm"
              style={{ maxWidth: 240 }}
              placeholder="Find a learner..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          {byClass.map(([classId, g]) => {
            const n = classPicked(g.items);
            const all = n === g.items.length;
            const showList = expanded.has(classId) || (q !== "" && g.items.some((r) => r.student_name.toLowerCase().includes(q) || r.student_code.toLowerCase().includes(q)));
            const list = q ? g.items.filter((r) => r.student_name.toLowerCase().includes(q) || r.student_code.toLowerCase().includes(q)) : g.items;
            if (q && list.length === 0) return null;
            return (
              <div key={classId} className="border rounded p-2 mb-2">
                <div className="d-flex align-items-center gap-2">
                  <input
                    type="checkbox"
                    className="form-check-input mt-0"
                    checked={all}
                    ref={(el) => {
                      if (el) el.indeterminate = n > 0 && !all;
                    }}
                    disabled={running}
                    onChange={() => toggleClass(g.items)}
                  />
                  <strong className="flex-grow-1">
                    {g.name} <span className="text-muted small fw-normal">({n} of {g.items.length} selected)</span>
                  </strong>
                  <button className="btn btn-sm btn-link" disabled={running} onClick={() => toggleExpanded(classId)}>
                    {showList ? "Hide learners" : "Choose learners"}
                  </button>
                </div>
                {showList && (
                  <div className="ps-4 mt-1" style={{ maxHeight: 260, overflow: "auto" }}>
                    {list.map((r) => (
                      <label key={r.student_id} className="d-flex align-items-center gap-2 py-1 small mb-0" style={{ cursor: "pointer" }}>
                        <input type="checkbox" className="form-check-input mt-0" disabled={running} checked={picked.has(r.student_id)} onChange={() => toggleStudent(r.student_id)} />
                        <span>
                          {r.student_name} <span className="text-muted">{r.student_code}</span>
                        </span>
                      </label>
                    ))}
                  </div>
                )}
              </div>
            );
          })}

          <div className="d-flex flex-wrap align-items-center gap-3 mt-3">
            <button className="btn btn-success" disabled={running || picked.size === 0 || !settings} onClick={() => void start()}>
              Download {picked.size} report{picked.size === 1 ? "" : "s"} as ZIP
            </button>
            {running && (
              <button className="btn btn-outline-danger btn-sm" onClick={cancel}>
                Cancel
              </button>
            )}
            {(running || stage) && (
              <span className="text-muted small">
                {queue ? `Building ${Math.min(index + 1, queue.length)} of ${queue.length}${current ? `: ${current.name}` : ""}` : stage}
              </span>
            )}
          </div>
          {running && queue && (
            <div className="progress mt-2" style={{ height: 8 }}>
              <div className="progress-bar" style={{ width: `${Math.round((index / queue.length) * 100)}%` }} />
            </div>
          )}
          <p className="text-muted small mt-2 mb-0">
            The zip has a folder for each class with one PDF per learner. Reports are built on this computer one at a time, so keep this
            page open until the zip downloads. For many classes, download a few classes at a time.
          </p>
        </div>
      )}

      {current && settings && (
        <div style={{ position: "fixed", left: -10000, top: 0 }}>
          <ReportPrintSurface key={`zip-${current.studentId}`} snapshots={[current.snapshot]} settings={settings} onReady={handleReady} hidden />
        </div>
      )}
    </div>
  );
}
