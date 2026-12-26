import { Fragment, useEffect, useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import { EmisService } from "@services/cloud/EmisService";
import { CLASSES, LEVELS, type EmisPublicInfo, type Level } from "@/lib/emisModel";
import { EmisShell, Field, NumInput, toInt } from "@components/emis/EmisFormKit";

/** Public page: a head teacher sends or updates the school's EMIS return.
 *  Reached by the private link /emis/school/<token> from the District Education Office. */
export function EmisSchoolPage() {
  const { token = "" } = useParams();
  const [info, setInfo] = useState<EmisPublicInfo | null>(null);
  const [schoolId, setSchoolId] = useState("");
  const [state, setState] = useState<"pick" | "locked" | "form" | "done">("pick");
  const [verify, setVerify] = useState("");
  const [phoneTry, setPhoneTry] = useState("");
  const [t, setT] = useState<Record<string, string>>({ circuit: "", status: "", emis_code: "", head_name: "", head_phone: "", school_email: "", bank_name: "", account_number: "", branch: "" });
  const [n, setN] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [existing, setExisting] = useState(false);

  useEffect(() => {
    EmisService.publicInfo(token).then((i) => setInfo(i.ok && i.kind === "school" ? i : { ok: false })).catch(() => setInfo({ ok: false }));
  }, [token]);

  const school = info?.schools?.find((s) => s.id === schoolId);
  const set = (k: string, v: string) => setT((p) => ({ ...p, [k]: v }));
  const setNum = (k: string, v: string) => setN((p) => ({ ...p, [k]: v }));

  async function pick(id: string) {
    setSchoolId(id); setErr(null); setVerify(""); setPhoneTry(""); setExisting(false);
    if (!id) { setState("pick"); return; }
    setBusy(true);
    try {
      const r = await EmisService.schoolLookup(token, id);
      const s = info?.schools?.find((x) => x.id === id);
      if (r.exists) { setState("locked"); }
      else { setT((p) => ({ ...p, status: s?.status ?? "" })); setN({}); setState("form"); }
    } catch (e) { setErr(e instanceof Error ? e.message : "Could not check this school."); }
    finally { setBusy(false); }
  }

  async function load() {
    setBusy(true); setErr(null);
    try {
      const r = await EmisService.schoolLookup(token, schoolId, phoneTry);
      if (!r.matched || !r.data) { setErr("That phone number does not match the one sent before."); return; }
      const d = r.data as Record<string, unknown>;
      setT({
        circuit: String(d.circuit ?? ""), status: String(d.status ?? ""), emis_code: String(d.emis_code ?? ""), head_name: String(d.head_name ?? ""),
        head_phone: String(d.head_phone ?? ""), school_email: String(d.school_email ?? ""), bank_name: String(d.bank_name ?? ""),
        account_number: String(d.account_number ?? ""), branch: String(d.branch ?? ""),
      });
      const nn: Record<string, string> = {};
      Object.entries((d.n ?? {}) as Record<string, number>).forEach(([k, val]) => (nn[k] = String(val)));
      setN(nn); setVerify(phoneTry); setExisting(true); setState("form");
    } catch (e) { setErr(e instanceof Error ? e.message : "Could not load the return."); }
    finally { setBusy(false); }
  }

  const sums = useMemo(() => {
    const lv = (l: Level, sex: "b" | "g") => CLASSES.filter((c) => c.level === l).reduce((a, c) => a + toInt(n[`${c.key}_${sex}`]), 0);
    return { lv };
  }, [n]);

  async function submit() {
    setBusy(true); setErr(null);
    try {
      const nums: Record<string, number> = {};
      Object.entries(n).forEach(([k, v]) => { if (v !== "") nums[k] = Number(v); });
      const r = await EmisService.schoolSave(token, { ...t, school_id: schoolId, n: nums, verify_phone: verify });
      setDone(r); setState("done"); window.scrollTo(0, 0);
    } catch (e) { setErr(e instanceof Error ? e.message : "Could not send. Please try again."); window.scrollTo(0, 0); }
    finally { setBusy(false); }
  }

  if (!info) return <EmisShell title="School Data Return" sub="Loading…">{null}</EmisShell>;
  if (!info.ok) return <EmisShell title="School Data Return" sub="This link is not active."><div className="em-card"><p>Please ask the District Education Office for a new link.</p></div></EmisShell>;

  const common = { district: info.district, period: info.period };
  if (state === "done")
    return (
      <EmisShell title="School Data Return" sub={school?.name ?? ""} {...common}>
        <div className="em-ok">
          <h2 style={{ border: 0 }}>{done === "UPDATED" ? "Your changes have been saved" : "Thank you - your return has been received"}</h2>
          <p>You can open this link again at any time to update it. You will need the head teacher's phone number you typed.</p>
          <button className="em-btn alt" onClick={() => { setState("pick"); setSchoolId(""); }}>Send for another school</button>
        </div>
      </EmisShell>
    );

  return (
    <EmisShell title="School Data Return" sub="Enrolment, teachers, furniture and bank details" {...common}>
      {err && <div className="em-err">{err}</div>}
      <div className="em-card">
        <h2>Which school?</h2>
        <div className="em-grid">
          <Field label="Name of school" required>
            <select value={schoolId} onChange={(e) => void pick(e.target.value)} disabled={busy}>
              <option value="">Choose…</option>
              {info.schools?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </Field>
        </div>
        {state === "locked" && (
          <>
            <div className="em-info">This school has already sent its return. To change it, type the head teacher's phone number that was used.</div>
            <div className="em-grid">
              <Field label="Head teacher's phone number"><input inputMode="tel" value={phoneTry} onChange={(e) => setPhoneTry(e.target.value)} /></Field>
            </div>
            <button className="em-btn" onClick={load} disabled={busy || !phoneTry}>Load my return</button>
            <p className="em-hint">Forgot the number? Ask the District Education Office to reset it.</p>
          </>
        )}
      </div>

      {state === "form" && (
        <>
          {existing && <div className="em-info">You are updating the return already sent. Check the figures, change what is needed and press Save.</div>}
          <div className="em-card">
            <h2>School details</h2>
            <div className="em-grid" style={{ marginTop: 10 }}>
              <Field label="Circuit" required>
                <select value={t.circuit} onChange={(e) => set("circuit", e.target.value)}>
                  <option value="">Choose…</option>
                  {info.circuits?.map((c) => <option key={c}>{c}</option>)}
                </select>
              </Field>
              <Field label="Status of school" required>
                <select value={t.status} onChange={(e) => set("status", e.target.value)}>
                  <option value="public">PUBLIC</option><option value="private">PRIVATE</option>
                </select>
              </Field>
              <Field label="New EMIS code"><input value={t.emis_code} onChange={(e) => set("emis_code", e.target.value)} /></Field>
              <Field label="Name of head teacher" required><input value={t.head_name} onChange={(e) => set("head_name", e.target.value)} /></Field>
              <Field label="Contact number of head teacher" required><input inputMode="tel" value={t.head_phone} onChange={(e) => set("head_phone", e.target.value)} /></Field>
              <Field label="Institutional email of school"><input type="email" value={t.school_email} onChange={(e) => set("school_email", e.target.value)} /></Field>
            </div>
          </div>

          <div className="em-card">
            <h2>Enrolment (number of learners)</h2>
            <p className="em-hint">Leave a class empty if the school does not have it. Totals are worked out for you.</p>
            <table className="em-tbl">
              <thead><tr><th>Class</th><th>Boys</th><th>Girls</th><th className="t">Total</th></tr></thead>
              <tbody>
                {LEVELS.map((L) => (
                  <Fragment key={L.key}>
                    {CLASSES.filter((c) => c.level === L.key).map((c) => (
                      <tr key={c.key}>
                        <td>{c.label}</td>
                        <td><NumInput label={`${c.label} boys`} value={n[`${c.key}_b`]} onChange={(v) => setNum(`${c.key}_b`, v)} /></td>
                        <td><NumInput label={`${c.label} girls`} value={n[`${c.key}_g`]} onChange={(v) => setNum(`${c.key}_g`, v)} /></td>
                        <td className="t">{toInt(n[`${c.key}_b`]) + toInt(n[`${c.key}_g`])}</td>
                      </tr>
                    ))}
                    <tr className="sub" key={`${L.key}-sub`}>
                      <td>Total {L.label}</td><td>{sums.lv(L.key, "b")}</td><td>{sums.lv(L.key, "g")}</td><td className="t">{sums.lv(L.key, "b") + sums.lv(L.key, "g")}</td>
                    </tr>
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>

          <div className="em-card">
            <h2>Teachers</h2>
            <p className="em-hint">"Trained" means professionally trained. It cannot be more than all teachers.</p>
            <table className="em-tbl">
              <thead><tr><th>Level</th><th>Male</th><th>Female</th><th>Trained male</th><th>Trained female</th></tr></thead>
              <tbody>
                {LEVELS.map((L) => (
                  <tr key={L.key}>
                    <td>{L.label}</td>
                    {["t_%_m", "t_%_f", "tt_%_m", "tt_%_f"].map((p) => {
                      const k = p.replace("%", L.key);
                      return <td key={k}><NumInput label={`${L.label} ${k}`} value={n[k]} onChange={(v) => setNum(k, v)} /></td>;
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="em-card">
            <h2>Furniture available</h2>
            <div className="em-grid" style={{ marginTop: 10 }}>
              <Field label="Hexagonal desks (KG)"><NumInput label="hex" value={n.desk_hex} onChange={(v) => setNum("desk_hex", v)} /></Field>
              <Field label="Dual desks (Primary)"><NumInput label="dual" value={n.desk_dual} onChange={(v) => setNum("desk_dual", v)} /></Field>
              <Field label="Mono desks (JHS/SHS/TVET)"><NumInput label="mono" value={n.desk_mono} onChange={(v) => setNum("desk_mono", v)} /></Field>
              <Field label="Teachers' chairs"><NumInput label="chairs" value={n.chairs} onChange={(v) => setNum("chairs", v)} /></Field>
              <Field label="Teachers' tables"><NumInput label="tables" value={n.tables} onChange={(v) => setNum("tables", v)} /></Field>
            </div>
          </div>

          <div className="em-card">
            <h2>Bank details (public basic schools only)</h2>
            <div className="em-grid" style={{ marginTop: 10 }}>
              <Field label="Bank name"><input value={t.bank_name} onChange={(e) => set("bank_name", e.target.value)} /></Field>
              <Field label="Account number"><input inputMode="numeric" value={t.account_number} onChange={(e) => set("account_number", e.target.value)} /></Field>
              <Field label="Branch"><input value={t.branch} onChange={(e) => set("branch", e.target.value)} /></Field>
            </div>
          </div>

          <div className="em-sticky">
            <button className="em-btn" onClick={submit} disabled={busy}>{busy ? "Sending…" : existing ? "Save changes" : "Submit return"}</button>
            <span style={{ color: "#33466b" }}>Never type a password here.</span>
          </div>
        </>
      )}
    </EmisShell>
  );
}
