import { Fragment, useEffect, useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import { EmisService } from "@services/cloud/EmisService";
import { AGE_CLASSES, CLASSES, LEVELS, SHS_GRADES, SHS_NAME_RE, STAFF_CLASSES_GRID, ageClassTotal, ageKey, ageLabel, progGradeTotal, shsGradeTotal, type EmisPublicInfo, type Level } from "@/lib/emisModel";
import { EmisShsCard } from "@components/emis/EmisShsCard";
import { EmisShell, Field, NumInput, toInt } from "@components/emis/EmisFormKit";

const X_KEYS = ["community", "shs", "gsfp", "ind1", "ind2", "ind3", "ind4", "sol_head", "sol_community", "sol_district"] as const;

/** Public page: a head teacher sends or updates the school's EMIS return.
 *  Reached by the private link /emis/school/<token> from the District Education Office. */
const numsOf = (n: Record<string, string>) => {
  const o: Record<string, number> = {};
  Object.entries(n).forEach(([k, v]) => { if (v !== "") o[k] = Number(v); });
  return o;
};

export function EmisSchoolPage() {
  const { token = "" } = useParams();
  const [info, setInfo] = useState<EmisPublicInfo | null>(null);
  const [schoolId, setSchoolId] = useState("");
  const [state, setState] = useState<"pick" | "locked" | "form" | "done">("pick");
  const [verify, setVerify] = useState("");
  const [phoneTry, setPhoneTry] = useState("");
  const [t, setT] = useState<Record<string, string>>({ circuit: "", status: "", emis_code: "", head_name: "", head_phone: "", school_email: "", bank_name: "", account_number: "", branch: "" });
  const [x, setX] = useState<Record<string, string>>({});
  const [n, setN] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [existing, setExisting] = useState(false);
  const [ageCls, setAgeCls] = useState("kg1");

  useEffect(() => {
    EmisService.publicInfo(token).then((i) => setInfo(i.ok && i.kind === "school" ? i : { ok: false })).catch(() => setInfo({ ok: false }));
  }, [token]);

  const school = info?.schools?.find((s) => s.id === schoolId);
  const set = (k: string, v: string) => setT((p) => ({ ...p, [k]: v }));
  const setx = (k: string, v: string) => setX((p) => ({ ...p, [k]: v }));
  const setNum = (k: string, v: string) => setN((p) => ({ ...p, [k]: v }));

  async function pick(id: string) {
    setSchoolId(id); setErr(null); setVerify(""); setPhoneTry(""); setExisting(false);
    if (!id) { setState("pick"); return; }
    setBusy(true);
    try {
      const r = await EmisService.schoolLookup(token, id);
      const s = info?.schools?.find((q) => q.id === id);
      if (r.exists) { setState("locked"); }
      else { setT((p) => ({ ...p, status: s?.status ?? "" })); setN({}); setX(SHS_NAME_RE.test(s?.name ?? "") ? { shs: "YES" } : {}); setState("form"); }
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
      setN(nn);
      const xx: Record<string, string> = {};
      Object.entries((d.x ?? {}) as Record<string, string>).forEach(([k, val]) => (xx[k] = String(val)));
      setX(xx);
      setVerify(phoneTry); setExisting(true); setState("form");
    } catch (e) { setErr(e instanceof Error ? e.message : "Could not load the return."); }
    finally { setBusy(false); }
  }

  const shs = x.shs === "YES";
  const lv = (l: Level, sex: "b" | "g") => CLASSES.filter((c) => c.level === l).reduce((a, c) => a + toInt(n[`${c.key}_${sex}`]), 0);
  const staffTot = useMemo(() => {
    let a = 0;
    STAFF_CLASSES_GRID.forEach((c) => ["tp_m", "tp_f", "tn_m", "tn_f"].forEach((k) => { const [p, sx] = k.split("_"); a += toInt(n[`${p}_${c.key}_${sx}`]); }));
    return a;
  }, [n]);

  async function submit() {
    setBusy(true); setErr(null);
    try {
      const nums: Record<string, number> = {};
      Object.entries(n).forEach(([k, v]) => { if (v !== "") nums[k] = Number(v); });
      if (shs) SHS_GRADES.forEach((g) => (["b", "g"] as const).forEach((sx) => { const t = shsGradeTotal(n, g.key, sx) || progGradeTotal(n, g.key, sx); if (t > 0 || n[`${g.key}_${sx}`] === undefined) nums[`${g.key}_${sx}`] = t; }));
      const extra: Record<string, string> = {};
      X_KEYS.forEach((k) => { if (x[k]) extra[k] = x[k]; });
      const r = await EmisService.schoolSave(token, { ...t, school_id: schoolId, n: nums, x: extra, verify_phone: verify });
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

  const num = (k: string, label: string) => <Field label={label}><NumInput label={label} value={n[k]} onChange={(v) => setNum(k, v)} /></Field>;

  return (
    <EmisShell title="School Data Return" sub="Enrolment, teaching staff, rooms, furniture and bank details" {...common}>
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
              <Field label="School EMIS code"><input inputMode="numeric" value={t.emis_code} onChange={(e) => set("emis_code", e.target.value)} /></Field>
              <Field label="Community / location"><input value={x.community ?? ""} onChange={(e) => setx("community", e.target.value)} /></Field>
              <Field label="Is this a Senior High School (SHS)?">
                <select value={shs ? "YES" : "NO"} onChange={(e) => setx("shs", e.target.value === "YES" ? "YES" : "")}><option value="NO">No - basic school</option><option value="YES">Yes - Senior High School</option></select>
              </Field>
              {!shs && <Field label="Number of streams (classes per grade)"><NumInput label="streams" value={n.streams} onChange={(v) => setNum("streams", v)} /></Field>}
              <Field label="On the school feeding programme (GSFP)?">
                <select value={x.gsfp ?? ""} onChange={(e) => setx("gsfp", e.target.value)}>
                  <option value="">Choose…</option><option>YES</option><option>NO</option>
                </select>
              </Field>
              <Field label="Name of head teacher" required><input value={t.head_name} onChange={(e) => set("head_name", e.target.value)} /></Field>
              <Field label="Contact number of head teacher" required><input inputMode="tel" value={t.head_phone} onChange={(e) => set("head_phone", e.target.value)} /></Field>
              <Field label="Institutional email of school"><input type="email" value={t.school_email} onChange={(e) => set("school_email", e.target.value)} /></Field>
            </div>
            <p className="em-hint">The head teacher's other details (staff ID, Ghana Card, rank, qualifications) come from the head teacher's own staff record on the teacher link.</p>
          </div>

          {!shs && (<>
          <div className="em-card">
            <h2>Enrolment (number of learners)</h2>
            <p className="em-hint">Leave a class empty if the school does not have it. Totals are worked out for you.</p>
            <table className="em-tbl">
              <thead><tr><th>Class</th><th>Boys</th><th>Girls</th><th className="t">Total</th></tr></thead>
              <tbody>
                <tr>
                  <td>Nursery / Creche</td>
                  <td><NumInput label="nursery boys" value={n.nur_b} onChange={(v) => setNum("nur_b", v)} /></td>
                  <td><NumInput label="nursery girls" value={n.nur_g} onChange={(v) => setNum("nur_g", v)} /></td>
                  <td className="t">{toInt(n.nur_b) + toInt(n.nur_g)}</td>
                </tr>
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
                    <tr className="sub">
                      <td>Total {L.label}</td><td>{lv(L.key, "b")}</td><td>{lv(L.key, "g")}</td><td className="t">{lv(L.key, "b") + lv(L.key, "g")}</td>
                    </tr>
                  </Fragment>
                ))}
              </tbody>
            </table>
            <p className="em-hint">Nursery / Creche is counted on its own and is not added into the KG, Primary, JHS and SHS totals.</p>
          </div>


          <div className="em-card">
            <h2>Enrolment by age</h2>
            <p className="em-hint">Choose a class, then type the number of boys and girls of each age (age on the census date). Only the ages normally found in that class are shown. A learner younger or older than the ages shown goes in the nearest age shown. Tick marks show where the ages add up to the enrolment above.</p>
            <div className="em-pills">
              {AGE_CLASSES.map((c) => {
                const ab = ageClassTotal(numsOf(n), c.key, "b"), ag = ageClassTotal(numsOf(n), c.key, "g");
                const eb = toInt(n[`${c.key}_b`]), eg = toInt(n[`${c.key}_g`]);
                const filled = ab + ag > 0 || eb + eg > 0;
                const same = ab === eb && ag === eg;
                return <button type="button" key={c.key} className={`em-pill ${ageCls === c.key ? "on" : ""} ${filled ? (same ? "ok" : "bad") : ""}`} onClick={() => setAgeCls(c.key)}>{c.label}{filled && <i>{same ? "✓" : "!"}</i>}</button>;
              })}
            </div>
            {(() => {
              const c = AGE_CLASSES.find((q) => q.key === ageCls)!;
              const ages = Array.from({ length: c.hi - c.lo + 1 }, (_, i) => c.lo + i);
              const tb = ages.reduce((a, x) => a + toInt(n[ageKey(c.key, x, "b")]), 0), tg = ages.reduce((a, x) => a + toInt(n[ageKey(c.key, x, "g")]), 0);
              const eb = toInt(n[`${c.key}_b`]), eg = toInt(n[`${c.key}_g`]);
              return (
                <>
                  <table className="em-tbl em-age">
                    <thead><tr><th>Age</th><th>Boys</th><th>Girls</th></tr></thead>
                    <tbody>
                      {ages.map((a) => (
                        <tr key={a}>
                          <td>{ageLabel(a)}</td>
                          <td className="in"><NumInput label={`${c.label} ${ageLabel(a)} boys`} value={n[ageKey(c.key, a, "b")]} onChange={(v) => setNum(ageKey(c.key, a, "b"), v)} /></td>
                          <td className="in"><NumInput label={`${c.label} ${ageLabel(a)} girls`} value={n[ageKey(c.key, a, "g")]} onChange={(v) => setNum(ageKey(c.key, a, "g"), v)} /></td>
                        </tr>
                      ))}
                      <tr className="sub"><td>Total {c.label}</td><td>{tb}</td><td>{tg}</td></tr>
                    </tbody>
                  </table>
                  {(tb !== eb || tg !== eg) && (tb + tg > 0 || eb + eg > 0) && (
                    <div className="em-warn">
                      The ages add up to {tb} boys and {tg} girls, but the enrolment above says {eb} boys and {eg} girls for {c.label}.
                      {tb + tg > 0 && <> <button type="button" className="em-btn alt" style={{ padding: "6px 14px", fontSize: ".9rem" }} onClick={() => { setNum(`${c.key}_b`, String(tb)); setNum(`${c.key}_g`, String(tg)); }}>Use the age totals as the enrolment</button></>}
                    </div>
                  )}
                </>
              );
            })()}
          </div>

          </>)}
          {shs && <EmisShsCard n={n} set={setNum} />}

          <div className="em-card">
            <h2>Teaching staff by class</h2>
            <p className="em-hint">Count each teacher once, in the class he or she teaches. For JHS and SHS/TVET give the total for the whole level. "Professional" means professionally trained. Total entered: <b>{staffTot}</b></p>
            <div style={{ overflowX: "auto" }}>
              <table className="em-tbl">
                <thead><tr><th>Class</th><th>Professional male</th><th>Professional female</th><th>Non-prof. male</th><th>Non-prof. female</th></tr></thead>
                <tbody>
                  {STAFF_CLASSES_GRID.filter((c) => !shs || c.level === "shs").map((c) => (
                    <tr key={c.key}>
                      <td>{c.label}</td>
                      {["tp_m", "tp_f", "tn_m", "tn_f"].map((k) => {
                        const [p, sx] = k.split("_"); const key = `${p}_${c.key}_${sx}`;
                        return <td key={key}><NumInput label={`${c.label} ${k}`} value={n[key]} onChange={(v) => setNum(key, v)} /></td>;
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="em-card">
            <h2>Support staff, classrooms and furniture</h2>
            <div className="em-grid" style={{ marginTop: 10 }}>
              {num("cta_m", "Community Teaching Assistants - male")}{num("cta_f", "Community Teaching Assistants - female")}
              {num("nss_m", "National Service personnel - male")}{num("nss_f", "National Service personnel - female")}
              {!shs && <>{num("room_kg", "Classrooms in use - KG")}{num("room_pri", "Classrooms in use - Primary")}{num("room_jhs", "Classrooms in use - JHS")}</>}
              {!shs && <>{num("desk_hex", "Hexagonal desks (KG)")}{num("desk_dual", "Dual desks (Primary)")}</>}{num("desk_mono", "Mono desks (JHS/SHS/TVET)")}
              {num("chairs", "Teachers' chairs")}{num("tables", "Teachers' tables")}
            </div>
          </div>

          <div className="em-card">
            <h2>Indiscipline in the school</h2>
            <p className="em-hint">Type up to four kinds of indiscipline recorded this year (for example "truancy", "fighting"). Leave empty if there was none.</p>
            <div className="em-grid">
              {[1, 2, 3, 4].map((i) => <Field key={i} label={`Case ${i}`}><input value={x[`ind${i}`] ?? ""} onChange={(e) => setx(`ind${i}`, e.target.value)} /></Field>)}
              <Field label="What the school head / teachers can do"><input value={x.sol_head ?? ""} onChange={(e) => setx("sol_head", e.target.value)} /></Field>
              <Field label="What the community can do"><input value={x.sol_community ?? ""} onChange={(e) => setx("sol_community", e.target.value)} /></Field>
              <Field label="What the District Office can do"><input value={x.sol_district ?? ""} onChange={(e) => setx("sol_district", e.target.value)} /></Field>
            </div>
          </div>

          <div className="em-card">
            <h2>Bank details (public schools only)</h2>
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
