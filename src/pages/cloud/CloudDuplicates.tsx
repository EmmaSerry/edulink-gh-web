import { useEffect, useState } from "react";
import { rest } from "@/lib/supabaseClient";

interface Row {
  group_no: number;
  student_id: string;
  student_code: string;
  full_name: string;
  date_of_birth: string;
  status: string;
  class_name: string | null;
  created_at: string;
  marks: number;
  attendance: number;
  reason: string;
}

/**
 * Finds learners entered twice (same name in any order + same date of birth,
 * or same name in the same class) and lets the admin delete the extra copy.
 */
export function CloudDuplicates() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [target, setTarget] = useState<Row | null>(null);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);

  async function load() {
    setError(null);
    try {
      const data = await rest.rpc<Row[]>("list_duplicate_learners", { p_school_id: null });
      setRows(data ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load duplicates.");
      setRows([]);
    }
  }
  useEffect(() => {
    void load();
  }, []);

  async function remove() {
    if (!target) return;
    setBusy(true);
    setError(null);
    try {
      await rest.rpc<unknown>("delete_learner_permanently", { p_student_id: target.student_id, p_reason: "Duplicate entry" });
      setDone(`${target.full_name} was deleted.`);
      setTarget(null);
      setTyped("");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not delete this learner.");
    } finally {
      setBusy(false);
    }
  }

  const groups = new Map<number, Row[]>();
  (rows ?? []).forEach((r) => groups.set(r.group_no, [...(groups.get(r.group_no) ?? []), r]));

  return (
    <div>
      <h1 className="h4 mb-1">Duplicate learners</h1>
      <p className="text-muted small">
        Learners entered more than once: same name (in either order) with the same date of birth, or the same name in the
        same class. Keep the copy that has marks and delete the extra one.
      </p>
      {done && <div className="alert alert-success py-2">{done}</div>}
      {error && <div className="alert alert-danger py-2">{error}</div>}
      {rows === null && <p className="text-muted">Checking…</p>}
      {rows && rows.length === 0 && !error && <div className="alert alert-success">No duplicates found.</div>}

      {[...groups.entries()].map(([g, list]) => (
        <div key={g} className="actrs-card p-3 mb-3">
          <div className="small text-muted mb-2">{list[0].reason}</div>
          <div className="table-responsive">
            <table className="table table-sm align-middle mb-0">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Student ID</th>
                  <th>Date of birth</th>
                  <th>Class</th>
                  <th>Status</th>
                  <th>Marks</th>
                  <th>Attendance</th>
                  <th>Added</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {list.map((r) => (
                  <tr key={r.student_id}>
                    <td className="fw-semibold">{r.full_name}</td>
                    <td>{r.student_code}</td>
                    <td>{r.date_of_birth}</td>
                    <td>{r.class_name ?? "-"}</td>
                    <td>{r.status}</td>
                    <td>{r.marks}</td>
                    <td>{r.attendance}</td>
                    <td>{new Date(r.created_at).toLocaleDateString()}</td>
                    <td className="text-end">
                      <button type="button" className="btn btn-outline-danger btn-sm" onClick={() => { setTarget(r); setTyped(""); setDone(null); }}>
                        Delete
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ))}

      {target && (
        <div className="actrs-card p-4 mb-4" style={{ borderColor: "#dc3545" }}>
          <h2 className="h6 fw-bold text-danger">Delete {target.full_name} permanently?</h2>
          <p className="small mb-2">
            This erases this copy and its {target.marks} marks and {target.attendance} attendance records. It cannot be undone.
          </p>
          <label className="form-label small">Type the learner's full name to confirm</label>
          <div className="d-flex gap-2 flex-wrap">
            <input className="form-control" style={{ maxWidth: 360 }} value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={target.full_name} />
            <button type="button" className="btn btn-danger" disabled={busy || typed.trim().toLowerCase() !== target.full_name.trim().toLowerCase()} onClick={() => void remove()}>
              {busy ? "Deleting…" : "Delete permanently"}
            </button>
            <button type="button" className="btn btn-outline-secondary" onClick={() => setTarget(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
