import { useEffect, useState, type FormEvent } from "react";
import { CensusService } from "@services/cloud/CensusService";
import { CloudDistrictCensus } from "@pages/cloud/CloudDistrictCensus";

const KEY = "edulinkgh_census_view";

interface Stored {
  token: string;
  name: string;
  title: string | null;
  district: string;
  exp: number;
}

function loadStored(): Stored | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as Stored;
    return s.exp > Date.now() ? s : null;
  } catch {
    return null;
  }
}

/**
 * /census-view: read-only district census for officers who have no EduLink GH account.
 * The officer picks their role and types their staff ID, then the same census page with every editing control hidden.
 * The database enforces read-only: the officer's session can only call the census_view_* functions.
 */
export function CensusViewPage() {
  const [session, setSession] = useState<Stored | null>(loadStored);
  const [roles, setRoles] = useState<string[] | null>(null);
  const [role, setRole] = useState("");
  const [staffId, setStaffId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    document.title = "District census | EduLink GH";
    CensusService.viewRoles()
      .then(setRoles)
      .catch(() => setRoles([]));
  }, []);

  function signOut(message?: string) {
    sessionStorage.removeItem(KEY);
    setSession(null);
    setStaffId("");
    setError(message ?? null);
  }

  async function login(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await CensusService.viewLogin(role, staffId.trim());
      if (!r.ok || !r.token) {
        setError(
          r.locked
            ? "Too many wrong attempts. Please wait 15 minutes and try again."
            : "That staff ID does not match the role you chose. Check both and try again, or ask the district office to add you."
        );
        return;
      }
      const s: Stored = {
        token: r.token,
        name: r.name ?? "Officer",
        title: r.title ?? null,
        district: r.district ?? "",
        exp: Date.now() + 12 * 60 * 60 * 1000,
      };
      sessionStorage.setItem(KEY, JSON.stringify(s));
      setSession(s);
    } catch (ex) {
      setError(ex instanceof Error ? ex.message : "Could not sign in.");
    } finally {
      setBusy(false);
    }
  }

  if (session) {
    return (
      <div className="container-fluid p-3">
        <CloudDistrictCensus
          viewer={{
            session: session.token,
            name: session.name,
            title: session.title,
            district: session.district,
            onSignOut: () => signOut(),
            onExpired: () => signOut("Your access has ended. Please sign in again."),
          }}
        />
      </div>
    );
  }

  return (
    <div className="container py-5" style={{ maxWidth: 440 }}>
      <div className="actrs-card p-4">
        <h1 className="h5 mb-1">District school census</h1>
        <p className="text-muted small mb-3">For district office staff. Choose your role and enter your staff ID.</p>

        {error && <div className="alert alert-danger py-2 small">{error}</div>}

        <form onSubmit={login}>
          <label className="form-label small">Your role</label>
          <select className="form-select mb-3" value={role} onChange={(e) => setRole(e.target.value)} required>
            <option value="">{roles === null ? "Loading…" : "Choose your role"}</option>
            {(roles ?? []).map((r) => (
              <option key={r} value={r}>{r}</option>
            ))}
          </select>
          <label className="form-label small">Staff ID</label>
          <input
            className="form-control mb-3"
            value={staffId}
            onChange={(e) => setStaffId(e.target.value)}
            inputMode="numeric"
            autoComplete="off"
            required
          />
          <button className="btn btn-primary w-100" type="submit" disabled={busy || !role}>
            {busy ? "Checking…" : "View the census"}
          </button>
        </form>
      </div>
    </div>
  );
}
