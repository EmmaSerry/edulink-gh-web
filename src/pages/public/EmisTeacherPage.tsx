import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { EmisService } from "@services/cloud/EmisService";
import { ACADEMIC, OFFICE_RANK_CHOICES, PROFESSIONAL, PROF_STATUS, RANKS, SEX, STAFF_CLASSES, STAFF_LEVELS, STAFF_STATUS, TEACHER_TYPES, type EmisPublicInfo } from "@/lib/emisModel";
import { EmisShell, Field } from "@components/emis/EmisFormKit";

const EMPTY: Record<string, string> = {
  school_id: "", circuit: "", staff_id: "", name: "", dob: "", sex: "", type_of_teacher: "", status: "", level_taught: "", class_taught: "", subject_taught: "",
  schedule: "", ssf_number: "", ntc_license: "", professional_status: "", first_appointment: "", date_posted: "", current_rank: "", effective_date: "", date_assigned_head: "",
  highest_academic: "", academic_specialization: "", highest_professional: "", professional_specialization: "", additional_responsibility: "", contact: "",
  email: "", ghana_card: "", payslip_grade: "", grade_and_point: "", reposted: "", bank_name: "", account_number: "", branch: "", home_town: "",
};

/** Public page: a teacher / staff member sends or updates their own record for the nominal roll.
 *  Reached by the private link /emis/teacher/<token>. */
export function EmisTeacherPage() {
  const { token = "" } = useParams();
  const [info, setInfo] = useState<EmisPublicInfo | null>(null);
  const [f, setF] = useState<Record<string, string>>(EMPTY);
  const [lk, setLk] = useState({ id: "", phone: "" });
  const [verifyPhone, setVerifyPhone] = useState("");
  const [existing, setExisting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [lkMsg, setLkMsg] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  useEffect(() => {
    EmisService.publicInfo(token).then((i) => setInfo(i.ok && i.kind === "teacher" ? i : { ok: false })).catch(() => setInfo({ ok: false }));
  }, [token]);

  const set = (k: string, v: string) => setF((p) => ({ ...p, [k]: v, ...(k === "type_of_teacher" && v !== "HEADTEACHER" ? { date_assigned_head: "" } : {}) }));

  async function load() {
    setBusy(true); setLkMsg(null);
    try {
      const r = await EmisService.staffLookup(token, lk.id, lk.phone);
      if (!r.exists) { setLkMsg("No record with this Staff ID / Ghana Card has been sent yet - just fill in the form below."); return; }
      if (!r.matched || !r.data) { setLkMsg("The phone number does not match the one on the record sent before."); return; }
      const next: Record<string, string> = { ...EMPTY };
      Object.entries(r.data).forEach(([k, val]) => { if (k in next) next[k] = val === null || val === undefined ? "" : String(val); });
      setF(next); setVerifyPhone(lk.phone); setExisting(true);
      setLkMsg("Your record has been loaded. Change what is needed and press Save.");
    } catch (e) { setLkMsg(e instanceof Error ? e.message : "Could not load the record."); }
    finally { setBusy(false); }
  }

  async function submit() {
    setBusy(true); setErr(null);
    try {
      const r = await EmisService.staffSave(token, { ...f, date_assigned_head: f.type_of_teacher === "HEADTEACHER" ? f.date_assigned_head : "", verify_phone: verifyPhone });
      setDone(r); window.scrollTo(0, 0);
    } catch (e) { setErr(e instanceof Error ? e.message : "Could not send. Please try again."); window.scrollTo(0, 0); }
    finally { setBusy(false); }
  }

  if (!info) return <EmisShell title="Staff Data" sub="Loading…">{null}</EmisShell>;
  if (!info.ok) return <EmisShell title="Staff Data" sub="This link is not active."><div className="em-card"><p>Please ask the District Education Office for a new link.</p></div></EmisShell>;
  const common = { district: info.district, period: info.period };

  if (done)
    return (
      <EmisShell title="Staff Data" sub="Nominal roll" {...common}>
        <div className="em-ok">
          <h2 style={{ border: 0 }}>{done === "UPDATED" ? "Your changes have been saved" : "Thank you - your details have been received"}</h2>
          <p>To change anything later, open this link again and load your record with your Staff ID (or Ghana Card number) and phone number.</p>
          <button className="em-btn alt" onClick={() => { setDone(null); setF(EMPTY); setExisting(false); setVerifyPhone(""); setLk({ id: "", phone: "" }); setLkMsg(null); }}>Send for another teacher</button>
        </div>
      </EmisShell>
    );

  const level = f.level_taught;
  const isPublic = info.schools?.find((x) => x.id === f.school_id)?.status !== "private"; // payslip/bank details are for public-school staff
  const text = (k: string, label: string, required = false, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <Field label={label} required={required}><input value={f[k]} onChange={(e) => set(k, e.target.value)} {...props} /></Field>
  );
  const pick = (k: string, label: string, opts: string[], required = false) => (
    <Field label={label} required={required}>
      <select value={f[k]} onChange={(e) => set(k, e.target.value)}>
        <option value="">Choose…</option>
        {opts.map((o) => <option key={o}>{o}</option>)}
      </select>
    </Field>
  );
  const date = (k: string, label: string, required = false) => text(k, label, required, { type: "date" });

  return (
    <EmisShell title="Staff Data" sub="Nominal roll" {...common}>
      {err && <div className="em-err">{err}</div>}

      <div className="em-card">
        <h2>Already sent before?</h2>
        <p className="em-hint">Load your record to correct it. Type your Staff ID (or your Ghana Card number if you have no Staff ID) and the phone number on your record. New here? Skip this and fill in the form below.</p>
        <div className="em-grid">
          <Field label="Staff ID or Ghana Card number"><input value={lk.id} onChange={(e) => setLk({ ...lk, id: e.target.value })} /></Field>
          <Field label="Phone number"><input inputMode="tel" value={lk.phone} onChange={(e) => setLk({ ...lk, phone: e.target.value })} /></Field>
        </div>
        <button className="em-btn alt" onClick={load} disabled={busy || !lk.id || !lk.phone}>Load my record</button>
        {lkMsg && <div className="em-info" style={{ marginTop: 12 }}>{lkMsg}</div>}
      </div>

      <div className="em-card">
        <h2>Posting</h2>
        <div className="em-grid" style={{ marginTop: 10 }}>
          <Field label="Name of school" required>
            <select value={f.school_id} onChange={(e) => set("school_id", e.target.value)}>
              <option value="">Choose…</option>
              {info.schools?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </Field>
          {pick("circuit", "Circuit", info.circuits ?? [], true)}
          {pick("type_of_teacher", "Type of teacher", TEACHER_TYPES)}
          {pick("status", "Status", STAFF_STATUS, true)}
          {pick("level_taught", "Level taught", STAFF_LEVELS, true)}
          {(level === "KG" || level === "PRIMARY") && pick("class_taught", "Class taught (KG & Primary teachers only)", STAFF_CLASSES)}
          {(level === "JHS" || level === "SHS") && text("subject_taught", "Subject taught (JHS and SHS only)")}
          {(level === "DEO" || level === "SHS") && text("schedule", "Schedule (DEO and SHS admins only)")}
          {text("additional_responsibility", "Additional responsibility (SHEP, house master etc.)")}
        </div>
      </div>

      <div className="em-card">
        <h2>Personal details</h2>
        <p className="em-hint">Give your <b>Staff ID</b>, or your <b>Ghana Card number</b> if you have no Staff ID (you may give both). Your phone number is used later to prove it is you.</p>
        <div className="em-grid" style={{ marginTop: 10 }}>
          {text("name", "Name of staff", true)}
          {date("dob", "Date of birth", true)}
          {pick("sex", "Sex", SEX, true)}
          {text("staff_id", "Staff ID (public-school teachers)")}
          {text("contact", "Contact", true, { inputMode: "tel" })}
          {text("email", "Email address", false, { type: "email" })}
          {text("ghana_card", "Ghana Card number (GHA-.........-.) - needed if you have no Staff ID")}
          {text("home_town", "Home town")}
        </div>
      </div>

      <div className="em-card">
        <h2>Service and pay</h2>
        <div className="em-grid" style={{ marginTop: 10 }}>
          {text("ssf_number", "SSF number")}
          {text("ntc_license", "NTC licence number, if any")}
          {pick("professional_status", "Professional status", PROF_STATUS, true)}
          {date("first_appointment", "First appointment date", true)}
          {date("date_posted", "Date posted to current station", true)}
          {pick("current_rank", "Current rank", level === "DEO" ? OFFICE_RANK_CHOICES : RANKS, true)}
          {date("effective_date", "Date promoted to current rank (effective date)")}
          {f.type_of_teacher === "HEADTEACHER" && date("date_assigned_head", "Date assigned as head teacher")}
          {text("payslip_grade", "Current grade on payslip (e.g. PSH16)", isPublic)}
          {text("grade_and_point", "Grade and point (e.g. PSH16 point 3)", isPublic)}
          {pick("reposted", "Reposted in previous academic year(s)?", ["YES", "NO"])}
        </div>
      </div>

      <div className="em-card">
        <h2>Qualifications</h2>
        <div className="em-grid" style={{ marginTop: 10 }}>
          {pick("highest_academic", "Highest academic qualification", ACADEMIC, true)}
          {text("academic_specialization", "Specialization (academic)")}
          {pick("highest_professional", "Highest professional qualification", PROFESSIONAL)}
          {text("professional_specialization", "Specialization (professional)")}
        </div>
      </div>

      <div className="em-card">
        <h2>Bank details</h2>
        <div className="em-grid" style={{ marginTop: 10 }}>
          {text("bank_name", "Bank name", isPublic)}
          {text("account_number", "Account number", isPublic, { inputMode: "numeric" })}
          {text("branch", "Branch", isPublic)}
        </div>
      </div>

      <div className="em-sticky">
        <button className="em-btn" onClick={submit} disabled={busy}>{busy ? "Sending…" : existing ? "Save changes" : "Submit"}</button>
        <span style={{ color: "#33466b" }}>Your details go only to the District Education Office. Never type a password here.</span>
      </div>
    </EmisShell>
  );
}
