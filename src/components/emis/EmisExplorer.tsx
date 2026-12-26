import { useMemo, useState, type ReactNode } from "react";
import { downloadCsv } from "@/lib/csvExport";
import { ACADEMIC, CIRCUITS, LEVELS, NATIONAL_PTR, STAFF_LEVELS, ageOn, mask, pct, type EmisSchool, type StaffRow } from "@/lib/emisModel";
import { DEFAULT_SEATS, facilities, ptr, teacherNeed, type SchoolView } from "@/lib/emisStats";
import { Kpi, Section } from "./EmisBits";

/** "Explore & extract": pick filters, see the matching schools or staff, group them, and download exactly that list. */

type Mode = "schools" | "staff";
type Tri = "" | "yes" | "no";

const yearsFrom = (iso: string | null | undefined, now = Date.now()): number | null => {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  return isNaN(t) ? null : Math.max(0, Math.floor((now - t) / (365.25 * 86400000)));
};
const num = (s: string) => (s.trim() === "" ? null : Number(s));
const tri = (t: Tri, val: boolean) => t === "" || (t === "yes") === val;

function Chips({ options, picked, onChange }: { options: string[]; picked: string[]; onChange: (p: string[]) => void }) {
  return (
    <div className="d-flex flex-wrap gap-1">
      {options.map((o) => {
        const on = picked.includes(o);
        return <button key={o} type="button" className={`btn btn-sm ${on ? "btn-primary" : "btn-outline-secondary"}`} onClick={() => onChange(on ? picked.filter((x) => x !== o) : [...picked, o])}>{o}</button>;
      })}
    </div>
  );
}
function Lbl({ t, children }: { t: string; children: ReactNode }) {
  return <div className="col-6 col-md-4 col-xl-3"><label className="form-label small mb-1">{t}</label>{children}</div>;
}
function TriSel({ v, on }: { v: Tri; on: (t: Tri) => void }) {
  return <select className="form-select form-select-sm" value={v} onChange={(e) => on(e.target.value as Tri)}><option value="">Any</option><option value="yes">Yes</option><option value="no">No</option></select>;
}
function Rng({ a, b, setA, setB }: { a: string; b: string; setA: (s: string) => void; setB: (s: string) => void }) {
  const f = (v: string, set: (s: string) => void, ph: string) => <input className="form-control form-control-sm" inputMode="numeric" placeholder={ph} value={v} onChange={(e) => set(e.target.value.replace(/[^0-9]/g, ""))} />;
  return <div className="d-flex gap-1">{f(a, setA, "from")}{f(b, setB, "to")}</div>;
}

export function EmisExplorer({ views, staff, schools, period }: { views: SchoolView[]; staff: StaffRow[]; schools: EmisSchool[]; period: string }) {
  const [mode, setMode] = useState<Mode>("schools");
  return (
    <>
      <div className="d-flex gap-2 mb-3 no-print">
        <button className={`btn ${mode === "schools" ? "btn-primary" : "btn-outline-secondary"}`} onClick={() => setMode("schools")}>Schools</button>
        <button className={`btn ${mode === "staff" ? "btn-primary" : "btn-outline-secondary"}`} onClick={() => setMode("staff")}>Teachers &amp; staff</button>
      </div>
      {mode === "schools" ? <SchoolExplorer views={views} period={period} /> : <StaffExplorer staff={staff} schools={schools} period={period} />}
    </>
  );
}

/* ================================================================= SCHOOLS */
interface SF {
  q: string; circuits: string[]; status: "" | "public" | "private"; ret: "" | "yes" | "no"; levels: string[];
  gsfp: Tri; email: Tri; emisCode: Tri; ages: Tri; classStaff: Tri; baseline: Tri;
  minL: string; maxL: string; short: Tri; ptrHigh: Tri; seatGap: Tri; overMin: string; girlsMax: string;
}
const SF0: SF = { q: "", circuits: [], status: "", ret: "", levels: [], gsfp: "", email: "", emisCode: "", ages: "", classStaff: "", baseline: "", minL: "", maxL: "", short: "", ptrHigh: "", seatGap: "", overMin: "", girlsMax: "" };

function SchoolExplorer({ views, period }: { views: SchoolView[]; period: string }) {
  const [f, setF] = useState<SF>(SF0);
  const [group, setGroup] = useState<"" | "circuit" | "status" | "community">("");
  const [reveal, setReveal] = useState(false);
  const set = <K extends keyof SF>(k: K, v: SF[K]) => setF((p) => ({ ...p, [k]: v }));

  const fac = useMemo(() => new Map(facilities(views, DEFAULT_SEATS).map((r) => [r.view.school.id, r])), [views]);
  const rows = useMemo(() => views.filter((v) => {
    const learners = v.total;
    const need = v.ret ? teacherNeed(v) : null;
    const short = need ? LEVELS.some((l) => need[l.key].gap > 0) : false;
    const ptrHigh = LEVELS.some((l) => { const t = v.tl[l.key].m + v.tl[l.key].f; const lr = v.byLevel[l.key].b + v.byLevel[l.key].g; return lr > 0 && t > 0 && lr / t > NATIONAL_PTR[l.key]; });
    const over = v.ages.kg.total + v.ages.pri.total + v.ages.jhs.total;
    const overPct = over > 0 ? pct(v.ages.kg.over + v.ages.pri.over + v.ages.jhs.over, over) : null;
    const girlsPct = learners > 0 ? pct(v.girls, learners) : null;
    if (f.q && !`${v.school.name} ${v.community} ${v.ret?.head_name ?? ""} ${v.ret?.emis_code ?? ""}`.toLowerCase().includes(f.q.toLowerCase())) return false;
    if (f.circuits.length && !f.circuits.includes(v.circuit)) return false;
    if (f.status && v.status !== f.status) return false;
    if (f.ret && (f.ret === "yes") !== !!v.ret) return false;
    if (f.levels.length && !f.levels.every((l) => v.levels[l as keyof typeof v.levels])) return false;
    if (!tri(f.gsfp, v.gsfp) || !tri(f.email, v.hasEmail) || !tri(f.emisCode, !!v.ret?.emis_code) || !tri(f.ages, v.hasAges)) return false;
    if (!tri(f.classStaff, !!v.ret && Object.keys(v.ret.n).some((k) => k.startsWith("tp_") || k.startsWith("tn_")))) return false;
    if (!tri(f.baseline, v.ret?.x?.baseline === "YES")) return false;
    const mn = num(f.minL), mx = num(f.maxL);
    if (mn !== null && learners < mn) return false;
    if (mx !== null && learners > mx) return false;
    if (f.short && !(v.ret && tri(f.short, short))) return false;
    if (f.ptrHigh && !(v.ret && tri(f.ptrHigh, ptrHigh))) return false;
    if (f.seatGap && !(v.ret && tri(f.seatGap, (fac.get(v.school.id)?.seatGap ?? 0) > 0))) return false;
    const om = num(f.overMin);
    if (om !== null && !(overPct !== null && overPct >= om)) return false;
    const gm = num(f.girlsMax);
    if (gm !== null && !(girlsPct !== null && girlsPct <= gm)) return false;
    return true;
  }).sort((a, b) => a.circuit.localeCompare(b.circuit) || a.school.name.localeCompare(b.school.name)), [views, f, fac]);

  const cell = (v: SchoolView) => {
    const need = v.ret ? teacherNeed(v) : null;
    const t = v.teachersAll;
    const short = need ? LEVELS.reduce((a, l) => a + Math.max(0, need[l.key].gap), 0) : 0;
    const over = v.ages.kg.total + v.ages.pri.total + v.ages.jhs.total;
    const overN = v.ages.kg.over + v.ages.pri.over + v.ages.jhs.over;
    const underN = v.ages.kg.under + v.ages.pri.under + v.ages.jhs.under;
    return {
      learners: v.total, girlsPct: v.total ? pct(v.girls, v.total) : 0, teachers: t, trainedPct: t ? pct(v.trained, t) : 0, ptr: ptr(v.total, t), short,
      seatGap: fac.get(v.school.id)?.seatGap ?? 0, overPct: over ? pct(overN, over) : null, underPct: over ? pct(underN, over) : null,
    };
  };
  const HEAD = ["School", "Circuit", "Status", "Community", "EMIS code", "Returned", "Head teacher", "Head phone", "School email", "GSFP", "KG learners", "Primary learners", "JHS learners", "SHS learners", "Nursery", "Total learners", "Girls %",
    "Teachers", "% trained", "Learners per teacher", "Teachers short", "Learners without a seat", "% above official age", "% below official age", "Staff records sent", "Last updated"];
  const toRow = (v: SchoolView) => {
    const c = cell(v);
    return [v.school.name, v.circuit, v.status.toUpperCase(), v.community, v.ret?.emis_code ?? "", v.ret ? "YES" : "NO", v.ret?.head_name ?? "", reveal ? v.ret?.head_phone ?? "" : mask(v.ret?.head_phone), v.ret?.school_email ?? "", v.gsfp ? "YES" : v.ret ? "NO" : "",
      v.byLevel.kg.b + v.byLevel.kg.g, v.byLevel.pri.b + v.byLevel.pri.g, v.byLevel.jhs.b + v.byLevel.jhs.g, v.byLevel.shs.b + v.byLevel.shs.g, v.nur.b + v.nur.g, c.learners, c.girlsPct,
      c.teachers, c.trainedPct, c.ptr, c.short, c.seatGap, c.overPct ?? "", c.underPct ?? "", v.staffSent, v.ret?.updated_at ?? ""];
  };
  const download = () => {
    const inc = window.confirm("Include the head teachers' phone numbers in the file?\n\nOK = include them, Cancel = leave them out.");
    const body = rows.map((v) => { const r = toRow(v); if (inc) r[7] = v.ret?.head_phone ?? ""; else r[7] = ""; return r; });
    downloadCsv(`emis-schools-filtered-${period.replace("/", "-")}.csv`, HEAD, body);
  };

  const sum = (k: "learners" | "teachers" | "short" | "seatGap") => rows.reduce((a, v) => a + cell(v)[k], 0);
  const grouped = useMemo(() => {
    if (!group) return [];
    const m = new Map<string, { schools: number; returned: number; learners: number; girls: number; teachers: number; trained: number }>();
    rows.forEach((v) => {
      const k = group === "circuit" ? v.circuit : group === "status" ? v.status.toUpperCase() : v.community || "NOT GIVEN";
      const x = m.get(k) ?? { schools: 0, returned: 0, learners: 0, girls: 0, teachers: 0, trained: 0 };
      x.schools++; if (v.ret) x.returned++; x.learners += v.total; x.girls += v.girls; x.teachers += v.teachersAll; x.trained += v.trained;
      m.set(k, x);
    });
    return Array.from(m.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [rows, group]);

  const presets: [string, Partial<SF>][] = [
    ["Not yet returned", { ret: "no" }], ["Short of teachers", { short: "yes" }], ["Learners per teacher above standard", { ptrHigh: "yes" }],
    ["Learners without seats", { seatGap: "yes" }], ["20% or more above official age", { overMin: "20" }], ["No age form filled", { ret: "yes", ages: "no" }],
    ["Baseline, not yet updated by school", { baseline: "yes" }], ["Updated by school", { baseline: "no", ret: "yes" }], ["No EMIS code", { ret: "yes", emisCode: "no" }], ["School-feeding schools", { gsfp: "yes" }],
  ];

  return (
    <>
      <Section title="Quick lists" i={0}>
        <div className="d-flex flex-wrap gap-2 no-print">
          {presets.map(([l, p]) => <button key={l} className="btn btn-outline-primary btn-sm" onClick={() => setF({ ...SF0, ...p })}>{l}</button>)}
          <button className="btn btn-outline-secondary btn-sm" onClick={() => setF(SF0)}>Clear all filters</button>
        </div>
      </Section>
      <Section title="Filters" i={1}>
        <div className="row g-2 no-print">
          <div className="col-12"><label className="form-label small mb-1">Circuit (none picked = all)</label><Chips options={CIRCUITS} picked={f.circuits} onChange={(p) => set("circuits", p)} /></div>
          <Lbl t="Search name, community, head, EMIS code"><input className="form-control form-control-sm" value={f.q} onChange={(e) => set("q", e.target.value)} /></Lbl>
          <Lbl t="Public / private"><select className="form-select form-select-sm" value={f.status} onChange={(e) => set("status", e.target.value as SF["status"])}><option value="">Both</option><option value="public">Public</option><option value="private">Private</option></select></Lbl>
          <Lbl t="Return sent"><TriSel v={f.ret as Tri} on={(t) => set("ret", t)} /></Lbl>
          <Lbl t="Runs these levels (all ticked)"><div className="d-flex gap-2 small pt-1">{LEVELS.map((l) => <label key={l.key}><input type="checkbox" className="form-check-input me-1" checked={f.levels.includes(l.key)} onChange={(e) => set("levels", e.target.checked ? [...f.levels, l.key] : f.levels.filter((x) => x !== l.key))} />{l.label}</label>)}</div></Lbl>
          <Lbl t="On school feeding (GSFP)"><TriSel v={f.gsfp} on={(t) => set("gsfp", t)} /></Lbl>
          <Lbl t="Has school email"><TriSel v={f.email} on={(t) => set("email", t)} /></Lbl>
          <Lbl t="Has EMIS code"><TriSel v={f.emisCode} on={(t) => set("emisCode", t)} /></Lbl>
          <Lbl t="Filled the age form"><TriSel v={f.ages} on={(t) => set("ages", t)} /></Lbl>
          <Lbl t="Still baseline data (not updated by school)"><TriSel v={f.baseline} on={(t) => set("baseline", t)} /></Lbl>
          <Lbl t="Gave teachers by class"><TriSel v={f.classStaff} on={(t) => set("classStaff", t)} /></Lbl>
          <Lbl t="Number of learners"><Rng a={f.minL} b={f.maxL} setA={(s) => set("minL", s)} setB={(s) => set("maxL", s)} /></Lbl>
          <Lbl t="Short of teachers"><TriSel v={f.short} on={(t) => set("short", t)} /></Lbl>
          <Lbl t="Learners per teacher above standard"><TriSel v={f.ptrHigh} on={(t) => set("ptrHigh", t)} /></Lbl>
          <Lbl t="Learners without a seat"><TriSel v={f.seatGap} on={(t) => set("seatGap", t)} /></Lbl>
          <Lbl t="At least this % above official age"><input className="form-control form-control-sm" inputMode="numeric" placeholder="e.g. 20" value={f.overMin} onChange={(e) => set("overMin", e.target.value.replace(/[^0-9]/g, ""))} /></Lbl>
          <Lbl t="Girls at most this %"><input className="form-control form-control-sm" inputMode="numeric" placeholder="e.g. 40" value={f.girlsMax} onChange={(e) => set("girlsMax", e.target.value.replace(/[^0-9]/g, ""))} /></Lbl>
        </div>
      </Section>

      <div className="row g-3 mb-3">
        <div className="col-6 col-lg-3"><Kpi label="Schools matching" value={rows.length} sub={`of ${views.length}`} i={0} /></div>
        <div className="col-6 col-lg-3"><Kpi label="Learners" value={sum("learners")} i={1} /></div>
        <div className="col-6 col-lg-3"><Kpi label="Teachers" value={sum("teachers")} sub={`${sum("short")} more needed`} i={2} /></div>
        <div className="col-6 col-lg-3"><Kpi label="Learners without a seat" value={sum("seatGap")} i={3} tone={sum("seatGap") ? "warn" : "good"} /></div>
      </div>

      <Section title={`Matching schools (${rows.length})`} right={
        <div className="d-flex gap-2 align-items-center flex-wrap no-print">
          <select className="form-select form-select-sm" style={{ width: 170 }} value={group} onChange={(e) => setGroup(e.target.value as typeof group)}><option value="">No grouping</option><option value="circuit">Group by circuit</option><option value="status">Group by public / private</option><option value="community">Group by community</option></select>
          <button className={`btn btn-sm ${reveal ? "btn-warning" : "btn-outline-secondary"}`} onClick={() => { if (!reveal && !window.confirm("Show the head teachers' phone numbers?")) return; setReveal(!reveal); }}>{reveal ? "Hide phones" : "Show phones"}</button>
          <button className="btn btn-primary btn-sm" disabled={rows.length === 0} onClick={download}>Download CSV</button>
        </div>}>
        {group && grouped.length > 0 && (
          <div className="table-responsive mb-3"><table className="table table-sm mb-0">
            <thead><tr><th>{group === "circuit" ? "Circuit" : group === "status" ? "Status" : "Community"}</th><th className="text-end">Schools</th><th className="text-end">Returned</th><th className="text-end">Learners</th><th className="text-end">Girls %</th><th className="text-end">Teachers</th><th className="text-end">% trained</th><th className="text-end">Learners per teacher</th></tr></thead>
            <tbody>{grouped.map(([k, x]) => <tr key={k}><td className="fw-semibold">{k}</td><td className="text-end">{x.schools}</td><td className="text-end">{x.returned}</td><td className="text-end">{x.learners.toLocaleString()}</td><td className="text-end">{pct(x.girls, x.learners)}%</td><td className="text-end">{x.teachers}</td><td className="text-end">{pct(x.trained, x.teachers)}%</td><td className="text-end">{ptr(x.learners, x.teachers) || "-"}</td></tr>)}</tbody></table>
            <button className="btn btn-outline-primary btn-sm mt-2 no-print" onClick={() => downloadCsv(`emis-schools-grouped-${group}.csv`, [group, "Schools", "Returned", "Learners", "Girls", "Teachers", "Trained", "Learners per teacher"], grouped.map(([k, x]) => [k, x.schools, x.returned, x.learners, x.girls, x.teachers, x.trained, ptr(x.learners, x.teachers)]))}>Download this summary</button>
          </div>
        )}
        <div className="table-responsive"><table className="table table-sm align-middle mb-0">
          <thead><tr><th>School</th><th>Circuit</th><th>Status</th><th className="text-end">Learners</th><th className="text-end">Girls %</th><th className="text-end">Teachers</th><th className="text-end">Per teacher</th><th className="text-end">Teachers short</th><th className="text-end">No seat</th><th className="text-end">% over age</th></tr></thead>
          <tbody>{rows.slice(0, 200).map((v) => { const c = cell(v); return (
            <tr key={v.school.id}><td className="fw-semibold">{v.school.name}<div className="small text-muted">{v.ret ? v.community : "not returned"}</div></td><td className="small">{v.circuit}</td><td className="small">{v.status}</td>
              <td className="text-end">{c.learners || "-"}</td><td className="text-end">{c.learners ? `${c.girlsPct}%` : "-"}</td><td className="text-end">{c.teachers || "-"}</td><td className="text-end">{c.ptr || "-"}</td>
              <td className={`text-end ${c.short ? "text-danger fw-semibold" : ""}`}>{v.ret ? c.short : "-"}</td><td className="text-end">{v.ret ? c.seatGap : "-"}</td><td className="text-end">{c.overPct === null ? "-" : `${c.overPct}%`}</td></tr>); })}</tbody></table></div>
        {rows.length > 200 && <p className="small text-muted mt-2 mb-0">Showing the first 200. The download has all {rows.length}.</p>}
        {rows.length === 0 && <p className="small text-muted mb-0">No school matches these filters.</p>}
      </Section>
    </>
  );
}

/* ================================================================= STAFF */
interface TF {
  q: string; circuits: string[]; sex: "" | "MALE" | "FEMALE"; prof: "" | "PROFESSIONAL" | "NON-PROFESSIONAL"; level: string; type: string; status: string; rank: string; academic: string;
  ageA: string; ageB: string; svcA: string; svcB: string; stationMin: string; rankMin: string; ntc: Tri; noStaffId: boolean; noGhana: boolean; noSsf: boolean; noEmail: boolean;
}
const TF0: TF = { q: "", circuits: [], sex: "", prof: "", level: "", type: "", status: "", rank: "", academic: "", ageA: "", ageB: "", svcA: "", svcB: "", stationMin: "", rankMin: "", ntc: "", noStaffId: false, noGhana: false, noSsf: false, noEmail: false };

function StaffExplorer({ staff, schools, period }: { staff: StaffRow[]; schools: EmisSchool[]; period: string }) {
  const [f, setF] = useState<TF>(TF0);
  const [group, setGroup] = useState<"" | "circuit" | "school" | "rank" | "academic" | "level" | "sex" | "age">("");
  const [reveal, setReveal] = useState(false);
  const set = <K extends keyof TF>(k: K, v: TF[K]) => setF((p) => ({ ...p, [k]: v }));
  const schoolName = useMemo(() => new Map(schools.map((s) => [s.id, s.name])), [schools]);
  const ranks = useMemo(() => Array.from(new Set(staff.map((s) => s.current_rank).filter(Boolean) as string[])).sort(), [staff]);
  const academics = useMemo(() => Array.from(new Set([...ACADEMIC, ...(staff.map((s) => s.highest_academic).filter(Boolean) as string[])])), [staff]);

  const rows = useMemo(() => staff.filter((s) => {
    const age = ageOn(s.dob);
    const svc = yearsFrom(s.first_appointment), station = yearsFrom(s.date_posted), inRank = yearsFrom(s.effective_date);
    if (f.q && !`${s.name} ${schoolName.get(s.school_id ?? "") ?? ""} ${s.staff_id ?? ""} ${s.subject_taught ?? ""}`.toLowerCase().includes(f.q.toLowerCase())) return false;
    if (f.circuits.length && !f.circuits.includes(s.circuit ?? "")) return false;
    if (f.sex && s.sex !== f.sex) return false;
    if (f.prof && s.professional_status !== f.prof) return false;
    if (f.level && s.level_taught !== f.level) return false;
    if (f.type && s.type_of_teacher !== f.type) return false;
    if (f.status && s.status !== f.status) return false;
    if (f.rank && s.current_rank !== f.rank) return false;
    if (f.academic && s.highest_academic !== f.academic) return false;
    const a1 = num(f.ageA), a2 = num(f.ageB);
    if ((a1 !== null || a2 !== null) && age === null) return false;
    if (a1 !== null && age! < a1) return false;
    if (a2 !== null && age! > a2) return false;
    const s1 = num(f.svcA), s2 = num(f.svcB);
    if ((s1 !== null || s2 !== null) && svc === null) return false;
    if (s1 !== null && svc! < s1) return false;
    if (s2 !== null && svc! > s2) return false;
    const sm = num(f.stationMin); if (sm !== null && !(station !== null && station >= sm)) return false;
    const rm = num(f.rankMin); if (rm !== null && !(inRank !== null && inRank >= rm)) return false;
    if (!tri(f.ntc, !!s.ntc_license)) return false;
    if (f.noStaffId && s.staff_id) return false;
    if (f.noGhana && s.ghana_card) return false;
    if (f.noSsf && s.ssf_number) return false;
    if (f.noEmail && s.email) return false;
    return true;
  }).sort((a, b) => (a.circuit ?? "").localeCompare(b.circuit ?? "") || a.name.localeCompare(b.name)), [staff, f, schoolName]);

  const HEAD = ["Name", "School", "Circuit", "Sex", "Age", "Type", "Status", "Level", "Class", "Subject", "Professional status", "Rank", "Years in rank", "Years at this station", "Years in service", "Highest academic", "Professional qualification", "NTC licence", "Additional responsibility", "Date assigned as head"];
  const body = (s: StaffRow) => [s.name, schoolName.get(s.school_id ?? "") ?? "", s.circuit ?? "", s.sex ?? "", ageOn(s.dob) ?? "", s.type_of_teacher ?? "", s.status ?? "", s.level_taught ?? "", s.class_taught ?? "", s.subject_taught ?? "", s.professional_status ?? "", s.current_rank ?? "",
    yearsFrom(s.effective_date) ?? "", yearsFrom(s.date_posted) ?? "", yearsFrom(s.first_appointment) ?? "", s.highest_academic ?? "", s.highest_professional ?? "", s.ntc_license ?? "", s.additional_responsibility ?? "", s.type_of_teacher === "HEADTEACHER" ? s.date_assigned_head ?? "" : ""];
  const download = () => {
    const inc = window.confirm("Include the sensitive columns (Staff ID, date of birth, SSF number, Ghana Card, phone, email) in the file?\n\nOK = include them, Cancel = leave them out.");
    downloadCsv(`emis-staff-filtered-${period.replace("/", "-")}.csv`, [...HEAD, ...(inc ? ["Staff ID", "Date of birth", "SSF number", "Ghana Card", "Contact", "Email"] : [])],
      rows.map((s) => [...body(s), ...(inc ? [s.staff_id ?? "", s.dob ?? "", s.ssf_number ?? "", s.ghana_card ?? "", s.contact ?? "", s.email ?? ""] : [])]));
  };

  const male = rows.filter((s) => s.sex === "MALE").length, prof = rows.filter((s) => s.professional_status === "PROFESSIONAL").length;
  const ages = rows.map((s) => ageOn(s.dob)).filter((a): a is number => a !== null);
  const avg = ages.length ? Math.round((ages.reduce((a, b) => a + b, 0) / ages.length) * 10) / 10 : 0;
  const grouped = useMemo(() => {
    if (!group) return [];
    const m = new Map<string, { n: number; m: number; f: number; prof: number }>();
    rows.forEach((s) => {
      const a = ageOn(s.dob);
      const k = group === "circuit" ? s.circuit ?? "NOT GIVEN" : group === "school" ? schoolName.get(s.school_id ?? "") ?? "NOT GIVEN" : group === "rank" ? s.current_rank ?? "NOT GIVEN" : group === "academic" ? s.highest_academic ?? "NOT GIVEN" : group === "level" ? s.level_taught ?? "NOT GIVEN" : group === "sex" ? s.sex ?? "NOT GIVEN" :
        a === null ? "Not given" : a < 30 ? "Under 30" : a < 40 ? "30-39" : a < 50 ? "40-49" : a < 55 ? "50-54" : "55 and above";
      const x = m.get(k) ?? { n: 0, m: 0, f: 0, prof: 0 };
      x.n++; if (s.sex === "MALE") x.m++; else x.f++; if (s.professional_status === "PROFESSIONAL") x.prof++;
      m.set(k, x);
    });
    return Array.from(m.entries()).sort((a, b) => b[1].n - a[1].n);
  }, [rows, group, schoolName]);

  const presets: [string, Partial<TF>][] = [
    ["Retiring soon (age 55+)", { ageA: "55" }], ["Non-professional teachers", { prof: "NON-PROFESSIONAL", status: "TEACHING" }], ["6+ years at the same station", { stationMin: "6" }],
    ["4+ years in current rank (promotion due)", { rankMin: "4" }], ["Head teachers", { type: "HEADTEACHER" }], ["No NTC licence", { ntc: "no", prof: "PROFESSIONAL" }],
    ["No Staff ID", { noStaffId: true }], ["Female teachers", { sex: "FEMALE", status: "TEACHING" }],
  ];
  const sel = (v: string, on: (s: string) => void, all: string, opts: string[]) => <select className="form-select form-select-sm" value={v} onChange={(e) => on(e.target.value)}><option value="">{all}</option>{opts.map((o) => <option key={o}>{o}</option>)}</select>;
  const chk = (label: string, v: boolean, on: (b: boolean) => void) => <div className="col-6 col-md-4 col-xl-3"><label className="small d-flex align-items-center gap-1 pt-4"><input type="checkbox" className="form-check-input mt-0" checked={v} onChange={(e) => on(e.target.checked)} />{label}</label></div>;

  return (
    <>
      <Section title="Quick lists" i={0}>
        <div className="d-flex flex-wrap gap-2 no-print">
          {presets.map(([l, p]) => <button key={l} className="btn btn-outline-primary btn-sm" onClick={() => setF({ ...TF0, ...p })}>{l}</button>)}
          <button className="btn btn-outline-secondary btn-sm" onClick={() => setF(TF0)}>Clear all filters</button>
        </div>
      </Section>
      <Section title="Filters" i={1}>
        <div className="row g-2 no-print">
          <div className="col-12"><label className="form-label small mb-1">Circuit (none picked = all)</label><Chips options={CIRCUITS} picked={f.circuits} onChange={(p) => set("circuits", p)} /></div>
          <Lbl t="Search name, school, staff ID, subject"><input className="form-control form-control-sm" value={f.q} onChange={(e) => set("q", e.target.value)} /></Lbl>
          <Lbl t="Sex">{sel(f.sex, (s) => set("sex", s as TF["sex"]), "Any", ["MALE", "FEMALE"])}</Lbl>
          <Lbl t="Professional status">{sel(f.prof, (s) => set("prof", s as TF["prof"]), "Any", ["PROFESSIONAL", "NON-PROFESSIONAL"])}</Lbl>
          <Lbl t="Level taught">{sel(f.level, (s) => set("level", s), "Any", STAFF_LEVELS)}</Lbl>
          <Lbl t="Role">{sel(f.type, (s) => set("type", s), "Any", ["HEADTEACHER", "CLASS/SUBJECT TEACHER", "TEACHER IN ADMINISTRATION"])}</Lbl>
          <Lbl t="Teaching / non-teaching">{sel(f.status, (s) => set("status", s), "Any", ["TEACHING", "NON-TEACHING"])}</Lbl>
          <Lbl t="Rank">{sel(f.rank, (s) => set("rank", s), "Any", ranks)}</Lbl>
          <Lbl t="Highest academic qualification">{sel(f.academic, (s) => set("academic", s), "Any", academics)}</Lbl>
          <Lbl t="Age (years)"><Rng a={f.ageA} b={f.ageB} setA={(s) => set("ageA", s)} setB={(s) => set("ageB", s)} /></Lbl>
          <Lbl t="Years in service"><Rng a={f.svcA} b={f.svcB} setA={(s) => set("svcA", s)} setB={(s) => set("svcB", s)} /></Lbl>
          <Lbl t="At least this many years at current station"><input className="form-control form-control-sm" inputMode="numeric" value={f.stationMin} onChange={(e) => set("stationMin", e.target.value.replace(/[^0-9]/g, ""))} /></Lbl>
          <Lbl t="At least this many years in current rank"><input className="form-control form-control-sm" inputMode="numeric" value={f.rankMin} onChange={(e) => set("rankMin", e.target.value.replace(/[^0-9]/g, ""))} /></Lbl>
          <Lbl t="Has NTC licence"><TriSel v={f.ntc} on={(t) => set("ntc", t)} /></Lbl>
          {chk("Has no Staff ID", f.noStaffId, (b) => set("noStaffId", b))}{chk("Has no Ghana Card", f.noGhana, (b) => set("noGhana", b))}{chk("Has no SSF number", f.noSsf, (b) => set("noSsf", b))}{chk("Has no email", f.noEmail, (b) => set("noEmail", b))}
        </div>
      </Section>

      <div className="row g-3 mb-3">
        <div className="col-6 col-lg-3"><Kpi label="Staff matching" value={rows.length} sub={`of ${staff.length}`} i={0} /></div>
        <div className="col-6 col-lg-3"><Kpi label="Male / Female" value={`${male} / ${rows.length - male}`} sub={`${pct(rows.length - male, rows.length)}% female`} i={1} /></div>
        <div className="col-6 col-lg-3"><Kpi label="Professional" value={prof} sub={`${pct(prof, rows.length)}%`} i={2} /></div>
        <div className="col-6 col-lg-3"><Kpi label="Average age" value={avg || "-"} i={3} /></div>
      </div>

      <Section title={`Matching staff (${rows.length})`} right={
        <div className="d-flex gap-2 align-items-center flex-wrap no-print">
          <select className="form-select form-select-sm" style={{ width: 170 }} value={group} onChange={(e) => setGroup(e.target.value as typeof group)}>
            <option value="">No grouping</option><option value="circuit">Group by circuit</option><option value="school">Group by school</option><option value="rank">Group by rank</option><option value="academic">Group by qualification</option><option value="level">Group by level</option><option value="sex">Group by sex</option><option value="age">Group by age band</option></select>
          <button className={`btn btn-sm ${reveal ? "btn-warning" : "btn-outline-secondary"}`} onClick={() => { if (!reveal && !window.confirm("Show phone numbers? Make sure nobody else is looking at the screen.")) return; setReveal(!reveal); }}>{reveal ? "Hide phones" : "Show phones"}</button>
          <button className="btn btn-primary btn-sm" disabled={rows.length === 0} onClick={download}>Download CSV</button>
        </div>}>
        {group && grouped.length > 0 && (
          <div className="table-responsive mb-3"><table className="table table-sm mb-0">
            <thead><tr><th>{group}</th><th className="text-end">Staff</th><th className="text-end">Male</th><th className="text-end">Female</th><th className="text-end">Professional</th></tr></thead>
            <tbody>{grouped.map(([k, x]) => <tr key={k}><td className="fw-semibold">{k}</td><td className="text-end">{x.n}</td><td className="text-end">{x.m}</td><td className="text-end">{x.f}</td><td className="text-end">{x.prof}</td></tr>)}</tbody></table>
            <button className="btn btn-outline-primary btn-sm mt-2 no-print" onClick={() => downloadCsv(`emis-staff-grouped-${group}.csv`, [group, "Staff", "Male", "Female", "Professional"], grouped.map(([k, x]) => [k, x.n, x.m, x.f, x.prof]))}>Download this summary</button>
          </div>
        )}
        <div className="table-responsive"><table className="table table-sm align-middle mb-0">
          <thead><tr><th>Name</th><th>School</th><th>Sex</th><th className="text-end">Age</th><th>Role</th><th>Rank</th><th className="text-end">In rank (yrs)</th><th className="text-end">At station (yrs)</th><th>Phone</th></tr></thead>
          <tbody>{rows.slice(0, 200).map((s) => (
            <tr key={s.id}><td className="fw-semibold">{s.name}<div className="small text-muted">{s.professional_status === "PROFESSIONAL" ? "Professional" : "Non-professional"} · {s.highest_academic}</div></td>
              <td className="small">{schoolName.get(s.school_id ?? "")}<div className="text-muted">{s.circuit}</div></td><td>{s.sex?.[0]}</td><td className="text-end">{ageOn(s.dob) ?? ""}</td>
              <td className="small">{s.type_of_teacher}</td><td className="small">{s.current_rank}</td><td className="text-end">{yearsFrom(s.effective_date) ?? ""}</td><td className="text-end">{yearsFrom(s.date_posted) ?? ""}</td>
              <td className="small">{reveal ? s.contact : mask(s.contact)}</td></tr>))}</tbody></table></div>
        {rows.length > 200 && <p className="small text-muted mt-2 mb-0">Showing the first 200. The download has all {rows.length}.</p>}
        {rows.length === 0 && <p className="small text-muted mb-0">No staff record matches these filters.</p>}
      </Section>
    </>
  );
}
