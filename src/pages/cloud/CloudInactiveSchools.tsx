import { useEffect, useMemo, useState } from "react";
import { rest } from "@/lib/supabaseClient";
import { downloadBook, Sheet, type St } from "@components/inactive/xlsxBook";

interface Row {
  school_id: string;
  school_name: string;
  school_code: string | null;
  district_name: string | null;
  approval_status: string;
  created_at: string;
  staff_accounts: number;
  last_sign_in: string | null;
  learners: number;
  scores: number;
  attendance: number;
  reports: number;
  fees: number;
  census_id: string | null;
  census_name: string | null;
  census_total: number | null;
  match_kind: string;
  enrolled_pct: number | null;
  no_activity: boolean;
}
interface CensusOpt {
  id: string;
  name: string;
  circuit: string | null;
  total: number;
}
type View = "liable" | "idle" | "unmatched" | "all";

const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString() : "never");

/**
 * Super Admin: schools that signed up but never used the system, compared with the district census.
 * A school is "liable for deletion" when it has recorded no marks, attendance, reports or fees AND its
 * enrolled learners are below the chosen share (default 50%) of the census enrolment of the same school.
 */
export function CloudInactiveSchools() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [options, setOptions] = useState<CensusOpt[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<View>("liable");
  const [threshold, setThreshold] = useState(50);
  const [search, setSearch] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [target, setTarget] = useState<Row[] | null>(null);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function load() {
    setError(null);
    try {
      const [r, o] = await Promise.all([
        rest.rpc<Row[]>("inactive_school_report", {}),
        rest.rpc<CensusOpt[]>("inactive_census_options", {}),
      ]);
      setRows(r ?? []);
      setOptions(o ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load the report.");
      setRows([]);
    }
  }
  useEffect(() => {
    void load();
  }, []);

  const isLiable = (r: Row) => r.no_activity && r.census_total !== null && r.census_total > 0 && (r.enrolled_pct ?? 0) < threshold;

  const counts = useMemo(() => {
    const all = rows ?? [];
    return {
      all: all.length,
      idle: all.filter((r) => r.no_activity).length,
      liable: all.filter(isLiable).length,
      unmatched: all.filter((r) => r.no_activity && !r.census_id).length,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, threshold]);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (rows ?? []).filter((r) => {
      if (q && !`${r.school_name} ${r.school_code ?? ""} ${r.district_name ?? ""}`.toLowerCase().includes(q)) return false;
      if (view === "liable") return isLiable(r);
      if (view === "idle") return r.no_activity;
      if (view === "unmatched") return r.no_activity && !r.census_id;
      return true;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, view, threshold, search]);

  async function link(r: Row, censusId: string) {
    setError(null);
    try {
      await rest.rpc<unknown>("set_school_census_link", { p_school_id: r.school_id, p_census_id: censusId || null });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save the match.");
    }
  }

  function exportExcel() {
    const sh = new Sheet("Inactive schools");
    sh.widths = [5, 38, 14, 22, 12, 12, 9, 12, 10, 8, 10, 8, 8, 36, 12, 10, 12, 14];
    const head: St = { grad: ["#0A1F44", "#1C6FEB"], deg: 0, color: "#FFFFFF", b: true, h: "center", v: "center", wrap: true, border: "#CBD5E8" };
    const cols = ["No.", "School", "Code", "District", "Status", "Signed up", "Staff", "Last sign-in", "Learners", "Marks", "Attendance", "Reports", "Fees", "Census school", "Census total", "Match", "% of census", "Verdict"];
    cols.forEach((c, i) => sh.set(1, i + 1, { v: c, s: head }));
    sh.heights.set(1, 34);
    shown.forEach((r, i) => {
      const cell: St = { border: "#CBD5E8", v: "center", fill: isLiable(r) ? "#FDE8EA" : i % 2 ? "#F3F6FC" : "#FFFFFF" };
      const vals: (string | number | null)[] = [
        i + 1, r.school_name, r.school_code, r.district_name, r.approval_status, fmt(r.created_at), r.staff_accounts, fmt(r.last_sign_in),
        r.learners, r.scores, r.attendance, r.reports, r.fees, r.census_name, r.census_total, r.match_kind, r.enrolled_pct,
        isLiable(r) ? `Liable (below ${threshold}%)` : r.no_activity ? "No activity" : "In use",
      ];
      vals.forEach((v, k) => sh.set(2 + i, k + 1, { v: v ?? "", s: cell }));
    });
    sh.freeze = [1, 2];
    downloadBook("Inactive schools.xlsx", [sh]);
  }

  async function runDelete() {
    if (!target) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    let ok = 0;
    const failed: string[] = [];
    for (const r of target) {
      try {
        await rest.rpc<unknown>("delete_school_completely", { p_school_id: r.school_id, p_confirm_name: r.school_name, p_reason: `Unused school: ${r.enrolled_pct ?? 0}% of census enrolled` });
        ok++;
      } catch (e) {
        failed.push(`${r.school_name}: ${e instanceof Error ? e.message : "failed"}`);
      }
    }
    setBusy(false);
    setTarget(null);
    setTyped("");
    setPicked(new Set());
    setMessage(`${ok} school${ok === 1 ? "" : "s"} deleted.${failed.length ? ` ${failed.length} could not be deleted: ${failed.join(" | ")}` : ""}`);
    await load();
  }

  const single = target && target.length === 1 ? target[0] : null;
  const confirmOk = target ? (single ? typed.trim().toLowerCase() === single.school_name.trim().toLowerCase() : typed.trim() === "DELETE") : false;
  const pickable = shown.filter((r) => r.no_activity);

  return (
    <div>
      <h1 className="h4 mb-1">Inactive schools</h1>
      <p className="text-muted small">
        Schools that signed up but have recorded no marks, attendance, reports or fees, compared with the district census. A school whose
        enrolled learners are below the share below, of its census enrolment, is liable for deletion.
      </p>

      {error && <div className="alert alert-danger py-2">{error}</div>}
      {message && <div className="alert alert-success py-2">{message}</div>}

      <div className="row g-3 mb-3">
        {[
          ["Schools on EduLink", counts.all, "all"],
          ["No activity", counts.idle, "idle"],
          [`Liable (below ${threshold}%)`, counts.liable, "liable"],
          ["No activity, no census match", counts.unmatched, "unmatched"],
        ].map(([label, n, v]) => (
          <div className="col-6 col-lg-3" key={String(v)}>
            <button type="button" className={`actrs-card p-3 w-100 text-start ${view === v ? "border border-primary" : ""}`} onClick={() => setView(v as View)}>
              <div className="small text-muted">{label}</div>
              <div className="h3 mb-0">{n as number}</div>
            </button>
          </div>
        ))}
      </div>

      <div className="d-flex flex-wrap gap-2 align-items-center mb-3">
        <input className="form-control form-control-sm" style={{ maxWidth: 260 }} placeholder="Search school, code or district" value={search} onChange={(e) => setSearch(e.target.value)} />
        <label className="small d-flex align-items-center gap-1">
          Liable below
          <input type="number" min={1} max={100} className="form-control form-control-sm" style={{ width: 70 }} value={threshold} onChange={(e) => setThreshold(Math.min(100, Math.max(1, Number(e.target.value) || 50)))} />
          % of census
        </label>
        <button type="button" className="btn btn-outline-primary btn-sm" onClick={exportExcel} disabled={shown.length === 0}>
          <i className="bi bi-file-earmark-excel me-1" />
          Export to Excel
        </button>
        <button
          type="button"
          className="btn btn-danger btn-sm ms-auto"
          disabled={picked.size === 0}
          onClick={() => {
            setTarget((rows ?? []).filter((r) => picked.has(r.school_id)));
            setTyped("");
          }}
        >
          Delete selected ({picked.size})
        </button>
      </div>

      {target && (
        <div className="actrs-card p-3 mb-3" style={{ borderColor: "#dc3545" }}>
          <h2 className="h6 fw-bold text-danger">
            {single ? `Delete ${single.school_name} completely?` : `Delete ${target.length} schools completely?`}
          </h2>
          <p className="small mb-2">
            This erases the school, its learners ({target.reduce((a, r) => a + r.learners, 0)} in total), staff accounts and logins for good. It cannot be undone.
            Only schools with no marks, attendance, reports or fees can be deleted this way.
          </p>
          {!single && <ul className="small">{target.slice(0, 12).map((r) => <li key={r.school_id}>{r.school_name}</li>)}{target.length > 12 && <li>…and {target.length - 12} more</li>}</ul>}
          <label className="form-label small">{single ? "Type the school's full name to confirm" : "Type DELETE to confirm"}</label>
          <div className="d-flex gap-2 flex-wrap">
            <input className="form-control form-control-sm" style={{ maxWidth: 360 }} value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={single ? single.school_name : "DELETE"} />
            <button type="button" className="btn btn-danger btn-sm" disabled={!confirmOk || busy} onClick={() => void runDelete()}>
              {busy ? "Deleting…" : "Delete permanently"}
            </button>
            <button type="button" className="btn btn-outline-secondary btn-sm" disabled={busy} onClick={() => setTarget(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}

      {rows === null ? (
        <p className="text-muted">Checking…</p>
      ) : shown.length === 0 ? (
        <div className="alert alert-success">No schools in this view.</div>
      ) : (
        <div className="actrs-card p-0 table-responsive">
          <table className="table table-sm align-middle mb-0">
            <thead>
              <tr>
                <th style={{ width: 30 }}>
                  <input
                    type="checkbox"
                    className="form-check-input"
                    checked={pickable.length > 0 && pickable.every((r) => picked.has(r.school_id))}
                    onChange={(e) => setPicked(e.target.checked ? new Set(pickable.map((r) => r.school_id)) : new Set())}
                  />
                </th>
                <th>School</th>
                <th>Signed up</th>
                <th>Staff</th>
                <th>Last sign-in</th>
                <th className="text-end">Learners</th>
                <th>Census school</th>
                <th className="text-end">Census</th>
                <th className="text-end">% enrolled</th>
                <th>Work done</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.school_id} className={isLiable(r) ? "table-danger" : ""}>
                  <td>
                    <input
                      type="checkbox"
                      className="form-check-input"
                      disabled={!r.no_activity}
                      checked={picked.has(r.school_id)}
                      onChange={(e) => {
                        const n = new Set(picked);
                        if (e.target.checked) n.add(r.school_id);
                        else n.delete(r.school_id);
                        setPicked(n);
                      }}
                    />
                  </td>
                  <td>
                    <div className="fw-semibold">{r.school_name}</div>
                    <div className="small text-muted">
                      {r.school_code ?? "-"} &middot; {r.district_name ?? "Independent"} &middot; {r.approval_status}
                    </div>
                  </td>
                  <td>{fmt(r.created_at)}</td>
                  <td>{r.staff_accounts}</td>
                  <td>{fmt(r.last_sign_in)}</td>
                  <td className="text-end">{r.learners}</td>
                  <td style={{ minWidth: 200 }}>
                    {r.census_id && r.match_kind !== "manual" ? (
                      <div className="small">
                        {r.census_name} <span className="text-muted">({r.match_kind})</span>
                      </div>
                    ) : null}
                    <select className="form-select form-select-sm" value={r.match_kind === "manual" ? r.census_id ?? "" : ""} onChange={(e) => void link(r, e.target.value)}>
                      <option value="">{r.census_id ? "Match another…" : r.match_kind === "ambiguous" ? "Several matches: choose…" : "No match: choose…"}</option>
                      {options.map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.name} ({o.total})
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="text-end">{r.census_total ?? "-"}</td>
                  <td className="text-end fw-semibold">{r.enrolled_pct !== null ? `${r.enrolled_pct}%` : "-"}</td>
                  <td className="small">
                    {r.no_activity ? <span className="badge text-bg-secondary">None</span> : `${r.scores} marks, ${r.attendance} att., ${r.reports} rep.`}
                  </td>
                  <td className="text-end">
                    <button
                      type="button"
                      className="btn btn-outline-danger btn-sm"
                      disabled={!r.no_activity}
                      title={r.no_activity ? "" : "This school has recorded work, so it cannot be deleted here"}
                      onClick={() => {
                        setTarget([r]);
                        setTyped("");
                      }}
                    >
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
