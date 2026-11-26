import { useEffect, useState } from "react";
import { CensusService, type OfficeStaff } from "@services/cloud/CensusService";

/**
 * Admin panel: the district office staff who may open the read-only census at /census-view without an account.
 * They pick their role and type their staff ID. Add anyone who is missing; switch off or remove to end access.
 */
export function CensusViewers() {
  const [list, setList] = useState<OfficeStaff[] | null>(null);
  const [name, setName] = useState("");
  const [sex, setSex] = useState("");
  const [staffId, setStaffId] = useState("");
  const [schedule, setSchedule] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [search, setSearch] = useState("");

  const link = `${window.location.origin}/census-view`;

  function load() {
    CensusService.officeStaff()
      .then(setList)
      .catch((e) => setError(e instanceof Error ? e.message : "Could not load the staff. Has the officer-access SQL been run?"));
  }
  useEffect(load, []);

  async function save() {
    setError(null);
    setBusy(true);
    try {
      await CensusService.saveOfficeStaff(name, sex, staffId, schedule);
      setName("");
      setSex("");
      setStaffId("");
      setSchedule("");
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save.");
    } finally {
      setBusy(false);
    }
  }

  function edit(s: OfficeStaff) {
    setName(s.staff_name);
    setSex(s.sex ?? "");
    setStaffId(s.staff_id);
    setSchedule(s.schedule);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function toggle(s: OfficeStaff) {
    try {
      await CensusService.setOfficeStaffActive(s.id, !s.active);
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not change access.");
    }
  }

  async function remove(s: OfficeStaff) {
    if (!window.confirm(`Remove ${s.staff_name}? They will no longer be able to open the census.`)) return;
    try {
      await CensusService.deleteOfficeStaff(s.id);
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not remove.");
    }
  }

  async function copyLink() {
    await navigator.clipboard.writeText(link);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  const q = search.trim().toLowerCase();
  const shown = (list ?? []).filter((s) => !q || `${s.staff_name} ${s.staff_id} ${s.schedule}`.toLowerCase().includes(q));

  return (
    <div className="actrs-card p-3 mb-3">
      <h2 className="h6 mb-1">District office staff access (no account needed)</h2>
      <p className="text-muted small">
        Staff listed here can view this census, read-only, without an EduLink GH account. They open the link below, choose their role from the
        drop-down, and type their staff ID. Their name and role then show at the top of the page. They cannot add, edit or delete anything and
        they do not see School submissions. Access lasts 12 hours after each sign-in. If a staff member is missing, add them below.
      </p>

      <div className="input-group input-group-sm mb-3">
        <span className="input-group-text">Link</span>
        <input className="form-control" readOnly value={link} onFocus={(e) => e.currentTarget.select()} />
        <button type="button" className="btn btn-outline-primary" onClick={copyLink}>
          {copied ? "Copied" : "Copy"}
        </button>
      </div>

      {error && <div className="alert alert-danger py-2">{error}</div>}

      <div className="fw-semibold small mb-1">Add or correct a staff member</div>
      <div className="row g-2 mb-3">
        <div className="col-md-3">
          <input className="form-control form-control-sm" placeholder="Full name" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="col-md-2">
          <select className="form-select form-select-sm" value={sex} onChange={(e) => setSex(e.target.value)}>
            <option value="">Sex</option>
            <option value="Male">Male</option>
            <option value="Female">Female</option>
          </select>
        </div>
        <div className="col-md-2">
          <input className="form-control form-control-sm" placeholder="Staff ID" value={staffId} onChange={(e) => setStaffId(e.target.value)} />
        </div>
        <div className="col-md-3">
          <input
            className="form-control form-control-sm"
            placeholder="Schedule, e.g. SISO, Language Coordinator"
            value={schedule}
            onChange={(e) => setSchedule(e.target.value)}
          />
        </div>
        <div className="col-md-2 d-grid">
          <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={save}>
            {busy ? "Saving…" : "Save staff"}
          </button>
        </div>
      </div>
      <div className="text-muted small mb-3">Several roles: separate them with commas. Using an existing staff ID updates that person.</div>

      <input className="form-control form-control-sm mb-2" style={{ maxWidth: 280 }} placeholder="Search staff" value={search} onChange={(e) => setSearch(e.target.value)} />

      <div className="table-responsive">
        <table className="table table-sm align-middle mb-0">
          <thead>
            <tr>
              <th>Name</th>
              <th>Sex</th>
              <th>Staff ID</th>
              <th>Schedule</th>
              <th>Last signed in</th>
              <th>Access</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {list === null && !error && (
              <tr><td colSpan={7} className="text-muted">Loading…</td></tr>
            )}
            {list !== null && shown.length === 0 && (
              <tr><td colSpan={7} className="text-muted">No staff to show.</td></tr>
            )}
            {shown.map((s) => (
              <tr key={s.id}>
                <td>{s.staff_name}</td>
                <td>{s.sex ?? "-"}</td>
                <td>{s.staff_id}</td>
                <td>{s.schedule}</td>
                <td>{s.last_login_at ? new Date(s.last_login_at).toLocaleString() : "Never"}</td>
                <td>
                  <span className={`badge ${s.active ? "text-bg-success" : "text-bg-secondary"}`}>{s.active ? "On" : "Off"}</span>
                </td>
                <td className="text-end text-nowrap">
                  <button type="button" className="btn btn-outline-primary btn-sm me-1" onClick={() => edit(s)}>
                    Edit
                  </button>
                  <button type="button" className="btn btn-outline-secondary btn-sm me-1" onClick={() => toggle(s)}>
                    {s.active ? "Switch off" : "Switch on"}
                  </button>
                  <button type="button" className="btn btn-outline-danger btn-sm" onClick={() => remove(s)}>
                    Remove
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
