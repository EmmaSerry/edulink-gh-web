import { useMemo, useState } from "react";
import { type CensusRow } from "./censusModel";
import { buildExtract, downloadExtractDocx, downloadExtractXlsx, type ExtractOptions } from "./censusExtract";

/**
 * "Enrolment extract" tab: one circuit per page (Word) / sheet (Excel), Public separate from Private,
 * class-by-class boys and girls together, and KG / Primary / JHS sums for every school.
 */
export function CensusExtract({ rows, district }: { rows: CensusRow[]; district: string }) {
  const allCircuits = useMemo(() => Array.from(new Set(rows.map((r) => r.circuit || "No circuit stated"))).sort(), [rows]);
  const hasNursery = useMemo(() => rows.some((r) => (r.n["nur_b"] ?? 0) + (r.n["nur_g"] ?? 0) > 0), [rows]);
  const [picked, setPicked] = useState<string[]>([]); // empty = all circuits
  const [pub, setPub] = useState(true);
  const [pri, setPri] = useState(true);
  const [nursery, setNursery] = useState(hasNursery);
  const [msg, setMsg] = useState<string | null>(null);

  const opts: ExtractOptions = {
    nursery,
    district,
    circuits: picked,
    types: [...(pub ? (["PUBLIC"] as const) : []), ...(pri ? (["PRIVATE"] as const) : [])],
  };
  const data = useMemo(() => buildExtract(rows, opts), [rows, picked, pub, pri, nursery]); // eslint-disable-line react-hooks/exhaustive-deps
  const schools = data.reduce((s, c) => s + c.groups.reduce((x, g) => x + g.lines.length, 0), 0);
  const learners = data.reduce((s, c) => s + c.total.all[0] + c.total.all[1], 0);
  const base = `${district} - Enrolment by circuit`.replace(/[\\/:*?"<>|]+/g, " ");

  function run(kind: "xlsx" | "docx") {
    setMsg(null);
    if (data.length === 0) return setMsg("Nothing to extract. Tick at least one school type and check the circuits.");
    try {
      if (kind === "xlsx") downloadExtractXlsx(`${base}.xlsx`, data, opts);
      else downloadExtractDocx(`${base}.docx`, data, opts);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Could not create the file.");
    }
  }

  const toggle = (c: string) => setPicked((p) => (p.includes(c) ? p.filter((x) => x !== c) : [...p, c]));

  return (
    <div className="actrs-card p-3 mb-3">
      <h2 className="h6 mb-1">Enrolment extract</h2>
      <p className="text-muted small mb-3">
        Each circuit gets a page for its Public schools and a separate page for its Private schools (a long list continues on the next page).
        Every school shows its enrolment class by class (boys and girls added together) with KG, Primary and JHS totals. Each group has its own
        total row, and public and private are never added together. Download as Excel or Word.
      </p>

      <div className="mb-2 small fw-semibold">Circuits {picked.length === 0 && <span className="text-muted fw-normal">(all {allCircuits.length} included)</span>}</div>
      <div className="d-flex flex-wrap gap-2 mb-3">
        {allCircuits.map((c) => (
          <label key={c} className={`btn btn-sm ${picked.length === 0 || picked.includes(c) ? "btn-primary" : "btn-outline-secondary"}`} style={{ cursor: "pointer" }}>
            <input type="checkbox" className="d-none" checked={picked.includes(c)} onChange={() => toggle(c)} />
            {c.toLowerCase().replace(/\b[a-z]/g, (x) => x.toUpperCase())}
          </label>
        ))}
        {picked.length > 0 && (
          <button type="button" className="btn btn-link btn-sm" onClick={() => setPicked([])}>
            Use all circuits
          </button>
        )}
      </div>
      <div className="text-muted small mb-3">Click circuits to choose only some. Leave none chosen to include every circuit.</div>

      <div className="d-flex flex-wrap gap-4 mb-3 small">
        <label className="form-check-label">
          <input type="checkbox" className="form-check-input me-1" checked={pub} onChange={(e) => setPub(e.target.checked)} />
          Public schools
        </label>
        <label className="form-check-label">
          <input type="checkbox" className="form-check-input me-1" checked={pri} onChange={(e) => setPri(e.target.checked)} />
          Private schools
        </label>
        <label className="form-check-label">
          <input type="checkbox" className="form-check-input me-1" checked={nursery} onChange={(e) => setNursery(e.target.checked)} />
          Include a Nursery/Creche (NUR) column and count it in TOTAL
        </label>
      </div>

      {msg && <div className="alert alert-warning py-2">{msg}</div>}

      <div className="d-flex flex-wrap align-items-center gap-2">
        <button type="button" className="btn btn-success" onClick={() => run("xlsx")}>
          <i className="bi bi-file-earmark-excel me-1" />Download Excel
        </button>
        <button type="button" className="btn btn-primary" onClick={() => run("docx")}>
          <i className="bi bi-file-earmark-word me-1" />Download Word
        </button>
        <span className="text-muted small">
          {data.length} circuit{data.length === 1 ? "" : "s"}, {schools} school{schools === 1 ? "" : "s"}, {learners.toLocaleString()} learners
        </span>
      </div>
    </div>
  );
}
