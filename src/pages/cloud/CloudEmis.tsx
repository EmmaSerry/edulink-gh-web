import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { downloadCsv } from "@/lib/csvExport";
import { EmisService, type EmisLink } from "@services/cloud/EmisService";
import { type Level, SHS_PROGRAMMES, progKey, SHS_AGES, SHS_GRADES, SHS_MOVES, shsAgeKey, shsAgeLabel, AGE_CLASSES, AGE_ROWS, CIRCUITS, CLASSES, LEVELS, OFFICIAL_AGE, STAFF_CLASSES_GRID, ageLabel, ageOn, mask, pct, teachersBy, type EmisSchool, type SchoolReturn, type StaffRow } from "@/lib/emisModel";
import { DEFAULT_SEATS, toBaseline, type Baseline, ageGrid, agg, buildViews, byCircuit, byStatus, facilities, gpi, ptr, staffStats, type Seats, type SchoolView } from "@/lib/emisStats";
import { downloadAgeWorkbook, downloadGsfpWorkbook, downloadRscWorkbook } from "@/lib/emisExports";
import { EmisExplorer } from "@components/emis/EmisExplorer";
import { Bar, BarList, CountUp, Kpi, Ring, Section } from "@components/emis/EmisBits";
import { EmisPresent } from "@components/emis/EmisPresent";

type Tab = "overview" | "explore" | "enrolment" | "teachers" | "facilities" | "schools" | "staff" | "reports" | "links";
const TABS: [Tab, string][] = [
  ["overview", "Dashboard"], ["explore", "Explore & extract"], ["enrolment", "Enrolment"], ["teachers", "Teachers"], ["facilities", "Rooms & furniture"],
  ["schools", "School returns"], ["staff", "Staff records"], ["reports", "Reports & exports"], ["links", "Links & settings"],
];
const n0 = (x: number) => x.toLocaleString();
const fmtDate = (s: string | null) => (s ? new Date(s).toLocaleDateString("en-GB") : "");
const when = (s: string) => new Date(s).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });

export function CloudEmis() {
  const [period, setPeriod] = useState("");
  const [periods, setPeriods] = useState<string[]>([]);
  const [schools, setSchools] = useState<EmisSchool[]>([]);
  const [returns, setReturns] = useState<SchoolReturn[]>([]);
  const [staff, setStaff] = useState<StaffRow[]>([]);
  const [baseline, setBaseline] = useState<Baseline | undefined>(undefined);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("overview");
  const [present, setPresent] = useState(false);

  const load = useCallback(async (p?: string) => {
    setLoading(true); setError(null);
    try {
      const cur = p ?? (await EmisService.period());
      const [sc, rt, st, ps, bl] = await Promise.all([EmisService.schools(), EmisService.returns(cur), EmisService.staff(cur), EmisService.periods(), EmisService.baseline(cur)]);
      setPeriod(cur); setSchools(sc); setReturns(rt); setStaff(st); setBaseline(bl.length ? toBaseline(bl) : undefined);
      setPeriods(Array.from(new Set([cur, ...ps])).sort().reverse());
    } catch (e) { setError(e instanceof Error ? e.message : "Could not load the EMIS data. Has RUN_1_emis.sql been run?"); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const views = useMemo(() => buildViews(schools, returns, staff), [schools, returns, staff]);

  return (
    <div>
      <div className="d-flex flex-wrap align-items-end justify-content-between gap-3 mb-3 no-print">
        <div>
          <h1 className="h4 mb-1">District EMIS</h1>
          <p className="text-muted small mb-0">School returns and staff records sent through the two private links.</p>
        </div>
        <div className="d-flex gap-2 align-items-end">
          <div>
            <label className="form-label small mb-1">Collection year</label>
            <select className="form-select" value={period} onChange={(e) => void load(e.target.value)}>
              {periods.map((p) => <option key={p}>{p}</option>)}
            </select>
          </div>
          <button className="btn btn-outline-secondary" onClick={() => void load(period)} disabled={loading}>{loading ? "Loading…" : "Refresh"}</button>
          <button className="btn btn-primary" onClick={() => setPresent(true)} disabled={loading || views.length === 0}>▶ Present</button>
        </div>
      </div>

      {error && <div className="alert alert-danger">{error}</div>}

      <ul className="nav nav-tabs mb-3 no-print flex-nowrap" style={{ overflowX: "auto", overflowY: "hidden" }}>
        {TABS.map(([k, l]) => (
          <li className="nav-item" key={k}><button className={`nav-link text-nowrap ${tab === k ? "active" : ""}`} onClick={() => setTab(k)}>{l}</button></li>
        ))}
      </ul>

      {tab === "overview" && <Overview views={views} staff={staff} />}
      {tab === "explore" && <EmisExplorer views={views} staff={staff} schools={schools} period={period} />}
      {tab === "enrolment" && <><Enrolment views={views} /><AgeProfile views={views} period={period} /><ShsProfile views={views} /></>}
      {tab === "teachers" && <Teachers views={views} staff={staff} />}
      {tab === "facilities" && <Furniture views={views} />}
      {tab === "schools" && <SchoolReturns views={views} reload={() => load(period)} period={period} />}
      {tab === "staff" && <StaffTab staff={staff} schools={schools} reload={() => load(period)} period={period} />}
      {tab === "reports" && <Reports views={views} staff={staff} period={period} baseline={baseline} />}
      {tab === "links" && <Links schools={schools} period={period} reload={(p) => load(p)} />}
      {present && <EmisPresent views={views} staff={staff} baseline={baseline} district="Wassa Amenfi Central" period={period} onClose={() => setPresent(false)} />}
    </div>
  );
}

/* ================================================================= OVERVIEW */
function Overview({ views, staff }: { views: SchoolView[]; staff: StaffRow[] }) {
  const [fStatus, setFStatus] = useState<"" | "public" | "private">("");
  const [fLevels, setFLevels] = useState<Level[]>([]);
  const [fSex, setFSex] = useState<"" | "b" | "g">("");
  const [fCirc, setFCirc] = useState<string[]>([]);
  const [showCirc, setShowCirc] = useState(false);
  const filtered = !!(fStatus || fLevels.length || fSex || fCirc.length);
  const lv = fLevels.length ? LEVELS.filter((l) => fLevels.includes(l.key)) : LEVELS;
  const base = views.filter((v) => !fCirc.length || fCirc.includes(v.circuit));
  const fv = base.filter((v) => (!fStatus || v.status === fStatus) && (!fLevels.length || !v.ret || fLevels.some((l) => v.levels[l])));
  const sent = fv.filter((v) => v.ret);
  const out = fv.filter((v) => !v.ret).sort((a, b) => a.school.name.localeCompare(b.school.name));
  const all = agg(fv), pub = agg(fv.filter((v) => v.status === "public")), priv = agg(fv.filter((v) => v.status === "private"));
  const sexL = (x: { b: number; g: number }) => (fSex === "b" ? x.b : fSex === "g" ? x.g : x.b + x.g);
  const sexT = (x: { m: number; f: number }) => (fSex === "b" ? x.m : fSex === "g" ? x.f : x.m + x.f);
  const learners = lv.reduce((a, l) => a + sexL(all.levels[l.key]), 0);
  const learnersAll = lv.reduce((a, l) => a + all.levels[l.key].b + all.levels[l.key].g, 0);
  const girls = lv.reduce((a, l) => a + all.levels[l.key].g, 0);
  const teachers = lv.reduce((a, l) => a + sexT(all.levels[l.key]), 0);
  const teachersAll = lv.reduce((a, l) => a + all.levels[l.key].m + all.levels[l.key].f, 0);
  const prof = lv.reduce((a, l) => a + all.levels[l.key].prof, 0);
  const nursery = fLevels.length ? 0 : fSex === "b" ? all.nur.b : fSex === "g" ? all.nur.g : all.nur.b + all.nur.g;
  const baseAll = agg(base), basePriv = agg(base.filter((v) => v.status === "private"));
  const privShare = pct(lv.reduce((a, l) => a + basePriv.levels[l.key].b + basePriv.levels[l.key].g, 0), lv.reduce((a, l) => a + baseAll.levels[l.key].b + baseAll.levels[l.key].g, 0));
  const circ = byCircuit(fv);
  const copy = () => navigator.clipboard?.writeText(out.map((v) => `${v.school.name} (${v.school.status})`).join("\n"));
  const lvlRows = lv.map((l) => { const x = all.levels[l.key]; const t = x.m + x.f; return { l, learners: sexL(x), girls: x.g, all: x.b + x.g, teachers: sexT(x), prof: x.prof, p: ptr(x.b + x.g, t), tAll: t }; });
  const maxL = Math.max(1, ...lvlRows.map((r) => r.learners));
  const std: Record<string, number> = { kg: 35, pri: 35, jhs: 30, shs: 25 };
  const reset = () => { setFStatus(""); setFLevels([]); setFSex(""); setFCirc([]); };
  const seg = <T extends string>(val: T, cur: T, on: (v: T) => void, label: string) => (
    <button key={val} type="button" className={`btn btn-sm ${cur === val ? "btn-primary" : "btn-outline-secondary"}`} onClick={() => on(val)}>{label}</button>
  );
  const summary = [fStatus ? (fStatus === "public" ? "Public schools" : "Private schools") : "All schools", fLevels.length ? lv.map((l) => l.label).join(" + ") : "All levels", fSex ? (fSex === "b" ? "Boys / male teachers" : "Girls / female teachers") : "Male and female", fCirc.length ? `${fCirc.length} circuit${fCirc.length > 1 ? "s" : ""}` : "All circuits"].join(" · ");
  return (
    <>
      <div className="actrs-card p-3 mb-3 no-print">
        <div className="d-flex flex-wrap align-items-center gap-3">
          <div className="d-flex align-items-center gap-1"><span className="small text-muted me-1">Schools</span>{seg<"" | "public" | "private">("", fStatus, setFStatus, "All")}{seg<"" | "public" | "private">("public", fStatus, setFStatus, "Public")}{seg<"" | "public" | "private">("private", fStatus, setFStatus, "Private")}</div>
          <div className="d-flex align-items-center gap-1 flex-wrap"><span className="small text-muted me-1">Level</span>
            <button type="button" className={`btn btn-sm ${fLevels.length === 0 ? "btn-primary" : "btn-outline-secondary"}`} onClick={() => setFLevels([])}>All</button>
            {LEVELS.map((l) => <button key={l.key} type="button" className={`btn btn-sm ${fLevels.includes(l.key) ? "btn-primary" : "btn-outline-secondary"}`} onClick={() => setFLevels(fLevels.includes(l.key) ? fLevels.filter((x) => x !== l.key) : [...fLevels, l.key])}>{l.label}</button>)}</div>
          <div className="d-flex align-items-center gap-1"><span className="small text-muted me-1">Sex</span>{seg<"" | "b" | "g">("", fSex, setFSex, "All")}{seg<"" | "b" | "g">("b", fSex, setFSex, "Male")}{seg<"" | "b" | "g">("g", fSex, setFSex, "Female")}</div>
          <button type="button" className={`btn btn-sm ${fCirc.length ? "btn-primary" : "btn-outline-secondary"}`} onClick={() => setShowCirc(!showCirc)}>Circuits{fCirc.length ? ` (${fCirc.length})` : ""} {showCirc ? "▴" : "▾"}</button>
          {filtered && <button type="button" className="btn btn-sm btn-outline-danger ms-auto" onClick={reset}>Clear filters</button>}
        </div>
        {showCirc && (
          <div className="d-flex flex-wrap gap-1 mt-2">
            {CIRCUITS.map((c) => <button key={c} type="button" className={`btn btn-sm ${fCirc.includes(c) ? "btn-primary" : "btn-outline-secondary"}`} onClick={() => setFCirc(fCirc.includes(c) ? fCirc.filter((x) => x !== c) : [...fCirc, c])}>{c}</button>)}
          </div>
        )}
        <div className="small text-muted mt-2">Showing: <b>{summary}</b> — {fv.length} school{fv.length === 1 ? "" : "s"}{fSex ? ". Trained %, girls % and learners per teacher use both sexes." : ""}</div>
      </div>

      <div className="emis-hero mb-3 emis-in">
        <div className="d-flex align-items-center gap-2 mb-3"><span className="emis-live" /><span className="small text-uppercase" style={{ letterSpacing: ".12em" }}>Live from the school and teacher links</span></div>
        <div className="row g-3 align-items-center">
          <div className="col-6 col-lg-3"><div className="emis-stat-label">Schools returned</div><div className="emis-stat"><CountUp value={sent.length} /> <span className="fs-5 opacity-75">/ {fv.length}</span></div></div>
          <div className="col-6 col-lg-3"><div className="emis-stat-label">{fSex === "b" ? "Boys" : fSex === "g" ? "Girls" : "Learners"}</div><div className="emis-stat"><CountUp value={learners} /></div>{nursery > 0 && <div className="small opacity-75">+ <CountUp value={nursery} /> nursery/creche</div>}</div>
          <div className="col-6 col-lg-3"><div className="emis-stat-label">{fSex === "b" ? "Male teachers" : fSex === "g" ? "Female teachers" : "Teachers at post"}</div><div className="emis-stat"><CountUp value={teachers} /></div><div className="small opacity-75">{n0(staff.length)} individual records received</div></div>
          <div className="col-6 col-lg-3"><div className="emis-stat-label">Learners per teacher</div><div className="emis-stat"><CountUp value={ptr(learnersAll, teachersAll)} decimals={1} /></div></div>
        </div>
      </div>

      {sent.some((v) => v.ret!.x?.baseline === "YES") && (
        <div className="alert alert-info py-2 small emis-in">
          <b>{sent.filter((v) => v.ret!.x?.baseline === "YES").length}</b> of the {sent.length} returns are still the <b>baseline data</b> loaded from the district's RSC and GSFP files and the district school census. <b>{sent.filter((v) => v.ret!.x?.baseline !== "YES").length}</b> have been confirmed or updated by the schools themselves.
        </div>
      )}
      <div className="row g-3 mb-3">
        {[
          { t: "Returns received", v: pct(sent.length, fv.length), c: "#4ade80", s: `${sent.length} of ${fv.length} schools` },
          { t: "Girls", v: pct(girls, learnersAll), c: "#ec4899", s: "of learners shown" },
          { t: "Teachers trained", v: pct(prof, teachersAll), c: "#22d3ee", s: "professional" },
          { t: "Private schools' share", v: privShare, c: "#f59e0b", s: "of learners shown" },
        ].map((r, k) => (
          <div className="col-6 col-lg-3" key={r.t}>
            <div className="actrs-card p-3 h-100 text-center emis-in" style={{ ["--i" as string]: k + 1 }}>
              <Ring value={r.v} color={r.c} size={118} sub={r.s} />
              <div className="small mt-2 fw-semibold">{r.t}</div>
            </div>
          </div>
        ))}
      </div>

      <div className="row g-3 mb-3">
        {lvlRows.map((r, k) => (
          <div className="col-6 col-xl-3" key={r.l.key}>
            <div className="actrs-card p-3 h-100 emis-in" style={{ ["--i" as string]: k + 5 }}>
              <div className="d-flex justify-content-between"><span className="fw-semibold">{r.l.label}</span><span className="small text-muted">{r.l.key === "kg" ? "nursery excluded" : ""}</span></div>
              <div className="emis-stat my-1"><CountUp value={r.learners} /></div>
              <Bar value={r.learners} max={maxL} />
              <div className="small mt-2 d-flex justify-content-between"><span>{r.teachers} {fSex === "b" ? "male " : fSex === "g" ? "female " : ""}teachers</span><span>{r.tAll ? pct(r.prof, r.tAll) : 0}% trained</span></div>
              <div className="small d-flex justify-content-between"><span>Girls {pct(r.girls, r.all)}%</span>
                <span className={r.p > std[r.l.key] ? "text-danger fw-semibold" : "text-success"}>{r.p ? `${r.p.toFixed(1)} : 1` : "-"}</span></div>
            </div>
          </div>
        ))}
      </div>

      <Section title="Submission tracker by circuit" i={9}>
        <div className="table-responsive">
          <table className="table table-sm align-middle mb-0">
            <thead><tr><th>Circuit</th><th className="text-center">Schools</th><th className="text-center">Returned</th><th style={{ minWidth: 140 }}>Progress</th><th className="text-center">Staff records</th></tr></thead>
            <tbody>
              {circ.map((g) => (
                <tr key={g.key}>
                  <td className="fw-semibold">{g.key}</td><td className="text-center">{g.schools}</td><td className="text-center">{g.submitted}</td>
                  <td><Bar value={g.submitted} max={g.schools} color={g.submitted === g.schools ? "#2fb36d" : undefined} /></td>
                  <td className="text-center">{g.staff}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="small text-muted mt-2 mb-0">A school that has not yet sent anything appears under "NOT KNOWN YET" because the circuit is chosen on the form. Public: {pub.returned} returned · Private: {priv.returned} returned.</p>
      </Section>

      <Section title={`Schools that have not sent a return (${out.length})`} i={10} right={out.length > 0 && <div className="d-flex gap-2 no-print"><button className="btn btn-outline-secondary btn-sm" onClick={copy}>Copy list</button><button className="btn btn-outline-primary btn-sm" onClick={() => downloadCsv("emis-outstanding-schools.csv", ["School", "Status"], out.map((v) => [v.school.name, v.school.status]))}>Download CSV</button></div>}>
        {out.length === 0 ? <p className="text-success mb-0">Every school has sent its return.</p> : (
          <div className="row g-1">{out.map((v) => <div className="col-md-6 small" key={v.school.id}>• {v.school.name} <span className="text-muted">({v.school.status})</span></div>)}</div>
        )}
      </Section>
    </>
  );
}

/* ================================================================= ENROLMENT */
function Enrolment({ views }: { views: SchoolView[] }) {
  const sent = views.filter((v) => v.ret);
  const circ = byCircuit(sent), stat = byStatus(sent);
  const lvl = LEVELS.map((l) => ({ l, b: sent.reduce((a, v) => a + v.byLevel[l.key].b, 0), g: sent.reduce((a, v) => a + v.byLevel[l.key].g, 0) }));
  const cls = CLASSES.map((c) => ({ c, b: sent.reduce((a, v) => a + (v.ret!.n[`${c.key}_b`] ?? 0), 0), g: sent.reduce((a, v) => a + (v.ret!.n[`${c.key}_g`] ?? 0), 0) }));
  const gp = (g: number, b: number) => { const x = gpi(g, b); return <span className={x < 0.9 ? "text-danger fw-semibold" : x > 1.1 ? "text-warning fw-semibold" : ""}>{x.toFixed(2)}</span>; };
  const dl = () => downloadCsv("emis-enrolment-by-circuit.csv", ["Circuit", "Schools returned", ...LEVELS.flatMap((l) => [`${l.label} boys`, `${l.label} girls`]), "Total boys", "Total girls", "Total", "GPI"],
    circ.map((g) => [g.key, g.submitted, ...LEVELS.flatMap((l) => [g.byLevel[l.key].b, g.byLevel[l.key].g]), g.boys, g.girls, g.boys + g.girls, gpi(g.girls, g.boys)]));
  return (
    <>
      <Section title="By level">
        <div className="table-responsive"><table className="table table-sm mb-0">
          <thead><tr><th>Level</th><th className="text-end">Boys</th><th className="text-end">Girls</th><th className="text-end">Total</th><th className="text-end" title="Girls per boy. Below 0.90 or above 1.10 is flagged.">Gender parity</th></tr></thead>
          <tbody>
            {lvl.map((r) => <tr key={r.l.key}><td>{r.l.label}</td><td className="text-end">{n0(r.b)}</td><td className="text-end">{n0(r.g)}</td><td className="text-end fw-semibold">{n0(r.b + r.g)}</td><td className="text-end">{gp(r.g, r.b)}</td></tr>)}
            <tr className="fw-bold"><td>All levels</td><td className="text-end">{n0(lvl.reduce((a, r) => a + r.b, 0))}</td><td className="text-end">{n0(lvl.reduce((a, r) => a + r.g, 0))}</td><td className="text-end">{n0(lvl.reduce((a, r) => a + r.b + r.g, 0))}</td><td className="text-end">{gp(lvl.reduce((a, r) => a + r.g, 0), lvl.reduce((a, r) => a + r.b, 0))}</td></tr>
          </tbody></table></div>
      </Section>
      <div className="row g-3">
        <div className="col-lg-6"><Section title="By class (boys + girls)"><BarList rows={cls.map((r) => ({ label: r.c.label, value: r.b + r.g }))} /></Section></div>
        <div className="col-lg-6"><Section title="Public and private"><div className="table-responsive"><table className="table table-sm mb-0">
          <thead><tr><th>Status</th><th className="text-end">Schools</th><th className="text-end">Boys</th><th className="text-end">Girls</th><th className="text-end">Total</th></tr></thead>
          <tbody>{stat.map((g) => <tr key={g.key}><td>{g.key}</td><td className="text-end">{g.submitted}</td><td className="text-end">{n0(g.boys)}</td><td className="text-end">{n0(g.girls)}</td><td className="text-end fw-semibold">{n0(g.boys + g.girls)}</td></tr>)}</tbody></table></div></Section></div>
      </div>
      <Section title="By circuit" right={<button className="btn btn-outline-primary btn-sm no-print" onClick={dl}>Download CSV</button>}>
        <div className="table-responsive"><table className="table table-sm align-middle mb-0">
          <thead><tr><th>Circuit</th><th className="text-center">Schools</th>{LEVELS.map((l) => <th key={l.key} className="text-end">{l.label}</th>)}<th className="text-end">Total</th><th className="text-end">Parity</th></tr></thead>
          <tbody>{circ.map((g) => <tr key={g.key}><td className="fw-semibold">{g.key}</td><td className="text-center">{g.submitted}</td>
            {LEVELS.map((l) => <td key={l.key} className="text-end">{n0(g.byLevel[l.key].b + g.byLevel[l.key].g)}</td>)}
            <td className="text-end fw-semibold">{n0(g.boys + g.girls)}</td><td className="text-end">{gp(g.girls, g.boys)}</td></tr>)}</tbody></table></div>
      </Section>
    </>
  );
}

/* ================================================================= TEACHERS */
function Teachers({ views, staff }: { views: SchoolView[]; staff: StaffRow[] }) {
  const sent = views.filter((v) => v.ret);
  const st = staffStats(staff);
  const circ = byCircuit(sent);
  const levelRows = LEVELS.map((l) => {
    const m = sent.reduce((a, v) => a + teachersBy(v.ret!.n, l.key, undefined, "m"), 0), f = sent.reduce((a, v) => a + teachersBy(v.ret!.n, l.key, undefined, "f"), 0);
    const trained = sent.reduce((a, v) => a + teachersBy(v.ret!.n, l.key, true), 0);
    const learners = sent.reduce((a, v) => a + v.byLevel[l.key].b + v.byLevel[l.key].g, 0);
    return { l, m, f, trained, learners };
  });
  const sorted = (o: Record<string, number>) => Object.entries(o).sort((a, b) => b[1] - a[1]).map(([label, value]) => ({ label, value }));
  const missing = sent.filter((v) => v.teachersAll > v.staffSent).sort((a, b) => (b.teachersAll - b.staffSent) - (a.teachersAll - a.staffSent));
  return (
    <>
      <Section title="Teachers reported by schools">
        <div className="table-responsive"><table className="table table-sm mb-0">
          <thead><tr><th>Level</th><th className="text-end">Male</th><th className="text-end">Female</th><th className="text-end">Total</th><th className="text-end">Trained</th><th className="text-end">% trained</th><th className="text-end">Learners per teacher</th></tr></thead>
          <tbody>{levelRows.map((r) => { const t = r.m + r.f; const p = ptr(r.learners, t); return (
            <tr key={r.l.key}><td>{r.l.label}</td><td className="text-end">{r.m}</td><td className="text-end">{r.f}</td><td className="text-end fw-semibold">{t}</td><td className="text-end">{r.trained}</td>
              <td className="text-end">{pct(r.trained, t)}%</td><td className="text-end"><span className={p > 35 && r.l.key !== "kg" ? "text-danger fw-semibold" : ""}>{p || "-"}</span></td></tr>); })}</tbody></table></div>
        <p className="small text-muted mt-2 mb-0">Learners per teacher above 35 (primary, JHS, SHS) is shown in red.</p>
      </Section>

      <Section title="Teachers and learners by circuit" right={<button className="btn btn-outline-primary btn-sm no-print" onClick={() => downloadCsv("emis-teachers-by-circuit.csv", ["Circuit", "Learners", "Teachers", "Trained", "% trained", "Learners per teacher"], circ.map((g) => [g.key, g.boys + g.girls, g.teachers, g.trained, pct(g.trained, g.teachers), ptr(g.boys + g.girls, g.teachers)]))}>Download CSV</button>}>
        <div className="table-responsive"><table className="table table-sm mb-0">
          <thead><tr><th>Circuit</th><th className="text-end">Learners</th><th className="text-end">Teachers</th><th className="text-end">Trained</th><th className="text-end">% trained</th><th className="text-end">Learners per teacher</th></tr></thead>
          <tbody>{circ.map((g) => <tr key={g.key}><td className="fw-semibold">{g.key}</td><td className="text-end">{n0(g.boys + g.girls)}</td><td className="text-end">{g.teachers}</td><td className="text-end">{g.trained}</td><td className="text-end">{pct(g.trained, g.teachers)}%</td><td className="text-end">{ptr(g.boys + g.girls, g.teachers) || "-"}</td></tr>)}</tbody></table></div>
      </Section>

      <h2 className="h6 mt-4">From the individual staff records ({st.total})</h2>
      <div className="row g-3 mb-3">
        <div className="col-6 col-lg-3"><Kpi label="Professional" value={st.professional} sub={`${pct(st.professional, st.total)}% · ${st.nonProfessional} non-professional`} /></div>
        <div className="col-6 col-lg-3"><Kpi label="Male / Female" value={`${st.male} / ${st.female}`} sub={`${pct(st.female, st.total)}% female`} /></div>
        <div className="col-6 col-lg-3"><Kpi label="Aged 55 or more" value={st.retiring.length} sub="retirement planning" tone={st.retiring.length ? "warn" : "good"} /></div>
        <div className="col-6 col-lg-3"><Kpi label="Six or more years at current station" value={st.longServing.length} sub="possible reposting" /></div>
      </div>
      <div className="row g-3">
        <div className="col-lg-4"><Section title="Age"><BarList rows={Object.entries(st.ageBands).map(([label, value]) => ({ label, value }))} color="#8b5cf6" /></Section></div>
        <div className="col-lg-4"><Section title="Highest academic qualification"><BarList rows={sorted(st.qualification)} color="#ec4899" /></Section></div>
        <div className="col-lg-4"><Section title="Rank"><BarList rows={sorted(st.rank).slice(0, 10)} color="#f59e0b" /></Section></div>
      </div>
      <Section title={`Staff aged 55 or more (${st.retiring.length})`} right={st.retiring.length > 0 && <button className="btn btn-outline-primary btn-sm no-print" onClick={() => downloadCsv("emis-retiring-staff.csv", ["Name", "School", "Rank", "Age", "Date posted"], st.retiring.map((x) => [x.name, views.find((v) => v.school.id === x.school_id)?.school.name ?? "", x.current_rank, ageOn(x.dob), x.date_posted]))}>Download CSV</button>}>
        {st.retiring.length === 0 ? <p className="text-muted small mb-0">None yet.</p> : (
          <div className="table-responsive"><table className="table table-sm mb-0"><thead><tr><th>Name</th><th>School</th><th>Rank</th><th className="text-end">Age</th></tr></thead>
            <tbody>{st.retiring.slice(0, 50).map((x) => <tr key={x.id}><td>{x.name}</td><td>{views.find((v) => v.school.id === x.school_id)?.school.name}</td><td>{x.current_rank}</td><td className="text-end">{ageOn(x.dob)}</td></tr>)}</tbody></table></div>
        )}
      </Section>
      <Section title="Schools where fewer staff records were sent than teachers reported" right={missing.length > 0 && <button className="btn btn-outline-primary btn-sm no-print" onClick={() => downloadCsv("emis-missing-staff-records.csv", ["School", "Circuit", "Teachers reported", "Staff records sent", "Missing"], missing.map((v) => [v.school.name, v.circuit, v.teachersAll, v.staffSent, v.teachersAll - v.staffSent]))}>Download CSV</button>}>
        {missing.length === 0 ? <p className="text-muted small mb-0">Nothing to chase.</p> : (
          <div className="table-responsive"><table className="table table-sm mb-0"><thead><tr><th>School</th><th>Circuit</th><th className="text-end">Reported</th><th className="text-end">Sent</th><th className="text-end">Missing</th></tr></thead>
            <tbody>{missing.slice(0, 60).map((v) => <tr key={v.school.id}><td>{v.school.name}</td><td>{v.circuit}</td><td className="text-end">{v.teachersAll}</td><td className="text-end">{v.staffSent}</td><td className="text-end text-danger fw-semibold">{v.teachersAll - v.staffSent}</td></tr>)}</tbody></table></div>
        )}
      </Section>
    </>
  );
}

/* ================================================================= FURNITURE */
function Furniture({ views }: { views: SchoolView[] }) {
  const [seats, setSeats] = useState<Seats>(DEFAULT_SEATS);
  const rows = useMemo(() => facilities(views, seats), [views, seats]);
  const worst = [...rows].filter((r) => r.seatGap > 0 || r.chairsGap > 0 || r.tablesGap > 0).sort((a, b) => b.seatGap - a.seatGap);
  const circ = CIRCUITS.map((c) => { const r = rows.filter((x) => x.view.circuit === c); return { c, learners: r.reduce((a, x) => a + x.learners, 0), gap: r.reduce((a, x) => a + x.seatGap, 0), chairs: r.reduce((a, x) => a + x.chairsGap, 0), tables: r.reduce((a, x) => a + x.tablesGap, 0) }; }).filter((x) => x.learners > 0);
  const totalGap = rows.reduce((a, x) => a + x.seatGap, 0);
  return (
    <>
      <div className="row g-3 mb-3">
        <div className="col-6 col-lg-3"><Kpi label="Learners without a seat" value={n0(totalGap)} sub={`${pct(totalGap, rows.reduce((a, x) => a + x.learners, 0))}% of learners`} tone={totalGap ? "bad" : "good"} /></div>
        <div className="col-6 col-lg-3"><Kpi label="Teachers' chairs needed" value={n0(rows.reduce((a, x) => a + x.chairsGap, 0))} /></div>
        <div className="col-6 col-lg-3"><Kpi label="Teachers' tables needed" value={n0(rows.reduce((a, x) => a + x.tablesGap, 0))} /></div>
        <div className="col-6 col-lg-3"><Kpi label="Schools with a gap" value={worst.length} sub={`of ${rows.length} that returned`} /></div>
      </div>
      <Section title="Classrooms">
        <div className="table-responsive"><table className="table table-sm mb-0"><thead><tr><th>Level</th><th className="text-end">Rooms in use</th><th className="text-end">Learners</th><th className="text-end">Learners per room</th></tr></thead>
          <tbody>{(["kg", "pri", "jhs"] as const).map((k) => { const a = agg(views); const rm = a.rooms[k]; const ln = a.levels[k].b + a.levels[k].g; return <tr key={k}><td>{LEVELS.find((l) => l.key === k)!.label}</td><td className="text-end">{rm}</td><td className="text-end">{n0(ln)}</td><td className="text-end">{rm ? (ln / rm).toFixed(1) : "-"}</td></tr>; })}</tbody></table></div>
      </Section>
      <Section title="How many learners does one desk seat?" right={<span className="small text-muted">Change if your desks differ</span>}>
        <div className="row g-2" style={{ maxWidth: 520 }}>
          {([["hex", "Hexagonal (KG)"], ["dual", "Dual (Primary)"], ["mono", "Mono (JHS/SHS)"]] as const).map(([k, l]) => (
            <div className="col-4" key={k}><label className="form-label small mb-1">{l}</label>
              <input type="number" min={1} className="form-control" value={seats[k]} onChange={(e) => setSeats({ ...seats, [k]: Math.max(1, Number(e.target.value) || 1) })} /></div>
          ))}
        </div>
        <p className="small text-muted mt-2 mb-0">KG learners are matched to hexagonal desks, primary to dual desks, JHS/SHS to mono desks. Teachers' chairs and tables are compared with the number of teachers the school reported.</p>
      </Section>
      <Section title="By circuit">
        <div className="table-responsive"><table className="table table-sm mb-0"><thead><tr><th>Circuit</th><th className="text-end">Learners</th><th className="text-end">Seat shortfall</th><th className="text-end">Chairs needed</th><th className="text-end">Tables needed</th></tr></thead>
          <tbody>{circ.map((r) => <tr key={r.c}><td className="fw-semibold">{r.c}</td><td className="text-end">{n0(r.learners)}</td><td className="text-end">{n0(r.gap)}</td><td className="text-end">{r.chairs}</td><td className="text-end">{r.tables}</td></tr>)}</tbody></table></div>
      </Section>
      <Section title="Schools with the biggest gaps" right={<button className="btn btn-outline-primary btn-sm no-print" onClick={() => downloadCsv("emis-furniture-gaps.csv", ["School", "Circuit", "Learners", "Seats available", "Seat shortfall", "Chairs needed", "Tables needed"], worst.map((r) => [r.view.school.name, r.view.circuit, r.learners, r.seatsHave, r.seatGap, r.chairsGap, r.tablesGap]))}>Download CSV</button>}>
        <div className="table-responsive"><table className="table table-sm mb-0"><thead><tr><th>School</th><th>Circuit</th><th className="text-end">Learners</th><th className="text-end">Seats</th><th className="text-end">Shortfall</th><th className="text-end">Chairs</th><th className="text-end">Tables</th></tr></thead>
          <tbody>{worst.slice(0, 80).map((r) => <tr key={r.view.school.id}><td>{r.view.school.name}</td><td>{r.view.circuit}</td><td className="text-end">{r.learners}</td><td className="text-end">{r.seatsHave}</td><td className="text-end text-danger fw-semibold">{r.seatGap}</td><td className="text-end">{r.chairsGap}</td><td className="text-end">{r.tablesGap}</td></tr>)}</tbody></table></div>
      </Section>
    </>
  );
}

/* ================================================================= SCHOOL RETURNS */
function SchoolReturns({ views, reload, period }: { views: SchoolView[]; reload: () => void; period: string }) {
  const [q, setQ] = useState(""); const [circ, setCirc] = useState(""); const [open, setOpen] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const [showBank, setShowBank] = useState(false);
  const rows = views.filter((v) => v.ret && (!circ || v.circuit === circ) && v.school.name.toLowerCase().includes(q.toLowerCase())).sort((a, b) => a.school.name.localeCompare(b.school.name));
  async function del(v: SchoolView) {
    if (!window.confirm(`Delete the return of ${v.school.name}? The school can then send it again. This cannot be undone.`)) return;
    setBusy(true); try { await EmisService.remove("school", v.ret!.id); reload(); } catch (e) { alert(e instanceof Error ? e.message : "Could not delete."); } finally { setBusy(false); }
  }
  const exportAll = () => {
    if (showBank && !window.confirm("The file will include bank account numbers. Keep it safe. Continue?")) return;
    downloadCsv(`emis-school-returns-${period.replace("/", "-")}.csv`,
      ["School", "Status", "Circuit", "EMIS code", "Head teacher", "Head phone", "School email", ...CLASSES.flatMap((c) => [`${c.label} boys`, `${c.label} girls`]), "Total boys", "Total girls", "Total",
        ...STAFF_CLASSES_GRID.flatMap((c) => [`${c.label} prof M`, `${c.label} prof F`, `${c.label} non-prof M`, `${c.label} non-prof F`]), "Nursery boys", "Nursery girls", "CTA M", "CTA F", "NSS M", "NSS F", "Rooms KG", "Rooms Primary", "Rooms JHS", "Streams", "Community", "GSFP", "Hexagonal desks", "Dual desks", "Mono desks", "Teachers chairs", "Teachers tables", ...(showBank ? ["Bank", "Account", "Branch"] : []), "Last updated"],
      rows.map((v) => { const n = v.ret!.n; return [v.school.name, v.ret!.status, v.circuit, v.ret!.emis_code, v.ret!.head_name, v.ret!.head_phone, v.ret!.school_email,
        ...CLASSES.flatMap((c) => [n[`${c.key}_b`] ?? 0, n[`${c.key}_g`] ?? 0]), v.boys, v.girls, v.total,
        ...STAFF_CLASSES_GRID.flatMap((c) => [n[`tp_${c.key}_m`] ?? 0, n[`tp_${c.key}_f`] ?? 0, n[`tn_${c.key}_m`] ?? 0, n[`tn_${c.key}_f`] ?? 0]),
        n.nur_b ?? 0, n.nur_g ?? 0, n.cta_m ?? 0, n.cta_f ?? 0, n.nss_m ?? 0, n.nss_f ?? 0, n.room_kg ?? 0, n.room_pri ?? 0, n.room_jhs ?? 0, n.streams ?? "", v.community, v.gsfp ? "YES" : "NO",
        n.desk_hex ?? 0, n.desk_dual ?? 0, n.desk_mono ?? 0, n.chairs ?? 0, n.tables ?? 0, ...(showBank ? [v.ret!.bank_name, v.ret!.account_number, v.ret!.branch] : []), v.ret!.updated_at]; }));
  };
  return (
    <Section title={`School returns (${rows.length})`} right={
      <div className="d-flex gap-2 flex-wrap align-items-center no-print">
        <input className="form-control form-control-sm" style={{ width: 190 }} placeholder="Search school…" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="form-select form-select-sm" style={{ width: 170 }} value={circ} onChange={(e) => setCirc(e.target.value)}><option value="">All circuits</option>{CIRCUITS.map((c) => <option key={c}>{c}</option>)}</select>
        <label className="small d-flex align-items-center gap-1"><input type="checkbox" className="form-check-input mt-0" checked={showBank} onChange={(e) => setShowBank(e.target.checked)} /> include bank details</label>
        <button className="btn btn-outline-primary btn-sm" onClick={exportAll}>Download CSV</button>
      </div>}>
      <div className="table-responsive"><table className="table table-sm align-middle mb-0">
        <thead><tr><th>School</th><th>Circuit</th><th>Head teacher</th><th className="text-end">Learners</th><th className="text-end">Teachers</th><th>Updated</th><th /></tr></thead>
        <tbody>{rows.map((v) => (
          <Fragment key={v.school.id}>
            <tr role="button" style={{ cursor: "pointer" }} onClick={() => setOpen(open === v.school.id ? null : v.school.id)}>
              <td className="fw-semibold">{v.school.name}</td><td>{v.circuit}</td><td>{v.ret!.head_name}<div className="small text-muted">{v.ret!.head_phone}</div></td>
              <td className="text-end">{n0(v.total)}</td><td className="text-end">{v.teachersAll}</td><td className="small">{v.ret!.x?.baseline === "YES" && v.ret!.update_count === 0 ? <span className="badge text-bg-secondary">Baseline - not yet updated by school</span> : when(v.ret!.updated_at)}{v.ret!.update_count > 0 && <span className="text-muted"> · edited {v.ret!.update_count}×</span>}</td>
              <td className="text-end"><button className="btn btn-outline-danger btn-sm" disabled={busy} onClick={(e) => { e.stopPropagation(); void del(v); }}>Reset</button></td>
            </tr>
            {open === v.school.id && (
              <tr><td colSpan={7}>
                <div className="row g-2 small">
                  <div className="col-md-6"><strong>Enrolment</strong><div>{CLASSES.map((c) => { const b = v.ret!.n[`${c.key}_b`], g = v.ret!.n[`${c.key}_g`]; return b || g ? <span key={c.key} className="me-3">{c.label}: {b ?? 0}B/{g ?? 0}G</span> : null; })}</div></div>
                  <div className="col-md-6"><strong>Teachers</strong><div>{LEVELS.map((l) => { const n = v.ret!.n; const t = teachersBy(n, l.key); return t ? <span key={l.key} className="me-3">{l.label}: {t} ({teachersBy(n, l.key, true)} trained)</span> : null; })}</div></div>
                  <div className="col-md-6"><strong>Furniture</strong><div>Hex {v.ret!.n.desk_hex ?? 0} · Dual {v.ret!.n.desk_dual ?? 0} · Mono {v.ret!.n.desk_mono ?? 0} · Chairs {v.ret!.n.chairs ?? 0} · Tables {v.ret!.n.tables ?? 0}</div></div>
                  <div className="col-md-6"><strong>Other</strong><div>EMIS code: {v.ret!.emis_code || "-"} · Email: {v.ret!.school_email || "-"} · Staff records sent: {v.staffSent}</div></div>
                </div>
              </td></tr>
            )}
          </Fragment>))}
        </tbody></table></div>
      {rows.length === 0 && <p className="text-muted small mb-0">No returns match.</p>}
    </Section>
  );
}

/* ================================================================= STAFF */
function StaffTab({ staff, schools, reload, period }: { staff: StaffRow[]; schools: EmisSchool[]; reload: () => void; period: string }) {
  const [q, setQ] = useState(""); const [circ, setCirc] = useState(""); const [lvl, setLvl] = useState(""); const [reveal, setReveal] = useState(false);
  const [open, setOpen] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const name = (id: string | null) => schools.find((s) => s.id === id)?.name ?? "";
  const rows = staff.filter((s) => (!circ || s.circuit === circ) && (!lvl || s.level_taught === lvl) &&
    (`${s.name} ${s.staff_id ?? ""} ${s.ssf_number ?? ""} ${s.ghana_card ?? ""} ${name(s.school_id)}`.toLowerCase().includes(q.toLowerCase())));
  const sens = (x: string | null) => (reveal ? x ?? "" : mask(x));
  const toggleReveal = () => { if (!reveal && !window.confirm("Show the sensitive details (SSF, Ghana Card, phone, bank)? Make sure nobody else is looking at the screen.")) return; setReveal(!reveal); };
  async function del(s: StaffRow) {
    if (!window.confirm(`Delete the record of ${s.name}? They can then send it again. This cannot be undone.`)) return;
    setBusy(true); try { await EmisService.remove("staff", s.id); reload(); } catch (e) { alert(e instanceof Error ? e.message : "Could not delete."); } finally { setBusy(false); }
  }
  const exportAll = () => {
    const inc = window.confirm("Include the sensitive columns (date of birth, SSF number, Ghana Card, phone, email, bank account) in the file?\n\nOK = include them, Cancel = leave them out.");
    downloadCsv(`emis-staff-${period.replace("/", "-")}.csv`,
      ["Name", "School", "Circuit", "Sex", "Type", "Status", "Level", "Class", "Subject", "Schedule", "Professional status", "Rank", "Effective date", "First appointment", "Date posted", "Highest academic", "Specialization", "Highest professional", "Specialization (prof.)", "Additional responsibility", "Grade on payslip", "Grade and point", "Reposted", "Home town", "NTC licence",
        ...(inc ? ["Staff ID", "Date of birth", "SSF number", "Ghana Card", "Contact", "Email", "Bank", "Account number", "Branch"] : [])],
      rows.map((s) => [s.name, name(s.school_id), s.circuit, s.sex, s.type_of_teacher, s.status, s.level_taught, s.class_taught, s.subject_taught, s.schedule, s.professional_status, s.current_rank, s.effective_date, s.first_appointment, s.date_posted, s.highest_academic, s.academic_specialization, s.highest_professional, s.professional_specialization, s.additional_responsibility, s.payslip_grade, s.grade_and_point, s.reposted, s.home_town, s.ntc_license,
        ...(inc ? [s.staff_id, s.dob, s.ssf_number, s.ghana_card, s.contact, s.email, s.bank_name, s.account_number, s.branch] : [])]));
  };
  return (
    <Section title={`Staff records (${rows.length} of ${staff.length})`} right={
      <div className="d-flex gap-2 flex-wrap align-items-center no-print">
        <input className="form-control form-control-sm" style={{ width: 200 }} placeholder="Name, ID or school…" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="form-select form-select-sm" style={{ width: 160 }} value={circ} onChange={(e) => setCirc(e.target.value)}><option value="">All circuits</option>{CIRCUITS.map((c) => <option key={c}>{c}</option>)}</select>
        <select className="form-select form-select-sm" style={{ width: 120 }} value={lvl} onChange={(e) => setLvl(e.target.value)}><option value="">All levels</option>{["KG", "PRIMARY", "JHS", "SHS", "DEO"].map((c) => <option key={c}>{c}</option>)}</select>
        <button className={`btn btn-sm ${reveal ? "btn-warning" : "btn-outline-secondary"}`} onClick={toggleReveal}>{reveal ? "Hide sensitive details" : "Show sensitive details"}</button>
        <button className="btn btn-outline-primary btn-sm" onClick={exportAll}>Download CSV</button>
      </div>}>
      <div className="table-responsive"><table className="table table-sm align-middle mb-0">
        <thead><tr><th>Name</th><th>School</th><th>Level</th><th>Sex</th><th>Rank</th><th>Qualification</th><th className="text-end">Age</th><th>Contact</th><th /></tr></thead>
        <tbody>{rows.slice(0, 300).map((s) => (
          <Fragment key={s.id}>
            <tr role="button" style={{ cursor: "pointer" }} onClick={() => setOpen(open === s.id ? null : s.id)}>
              <td className="fw-semibold">{s.name}<div className="small text-muted">{s.professional_status === "PROFESSIONAL" ? "Professional" : "Non-professional"}</div></td>
              <td>{name(s.school_id)}<div className="small text-muted">{s.circuit}</div></td><td>{s.level_taught}</td><td>{s.sex?.[0]}</td><td className="small">{s.current_rank}</td><td className="small">{s.highest_academic}</td>
              <td className="text-end">{ageOn(s.dob) ?? ""}</td><td className="small">{sens(s.contact)}</td>
              <td className="text-end"><button className="btn btn-outline-danger btn-sm" disabled={busy} onClick={(e) => { e.stopPropagation(); void del(s); }}>Reset</button></td>
            </tr>
            {open === s.id && (
              <tr><td colSpan={9}><div className="row g-2 small">
                {([["SSF number", sens(s.ssf_number)], ["Staff ID", sens(s.staff_id)], ["Date of birth", reveal ? fmtDate(s.dob) : "••/••/••••"], ["Ghana Card", sens(s.ghana_card)], ["Email", sens(s.email)],
                  ["Bank", reveal ? `${s.bank_name ?? ""} · ${s.account_number ?? ""} · ${s.branch ?? ""}` : "•••••"], ["Type", s.type_of_teacher], ["Class / subject", s.class_taught || s.subject_taught || s.schedule],
                  ["First appointment", fmtDate(s.first_appointment)], ["Posted to station", fmtDate(s.date_posted)], ["Grade", `${s.payslip_grade ?? ""} · ${s.grade_and_point ?? ""}`], ["Professional qualification", `${s.highest_professional ?? ""} ${s.professional_specialization ?? ""}`],
                  ["Home town", s.home_town], ["NTC licence", s.ntc_license], ["Additional responsibility", s.additional_responsibility], ["Last updated", when(s.updated_at)]] as [string, string | null][]).map(([k, v]) => (
                  <div className="col-md-4" key={k}><span className="text-muted">{k}:</span> {v || "-"}</div>))}
              </div></td></tr>
            )}
          </Fragment>))}
        </tbody></table></div>
      {rows.length > 300 && <p className="small text-muted mt-2 mb-0">Showing the first 300. Narrow the search or download the CSV for all.</p>}
    </Section>
  );
}

/* ================================================================= LINKS */
function Links({ schools, period, reload }: { schools: EmisSchool[]; period: string; reload: (p?: string) => void }) {
  const [links, setLinks] = useState<Record<string, EmisLink | undefined>>({});
  const [msg, setMsg] = useState<string | null>(null);
  const [newPeriod, setNewPeriod] = useState(""); const [name, setName] = useState(""); const [status, setStatus] = useState<"public" | "private">("public");
  const [filter, setFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState<"" | "public" | "private">("");
  const origin = window.location.origin;
  const loadLinks = useCallback(async () => {
    try { const [a, b] = await Promise.all([EmisService.link("school"), EmisService.link("teacher")]); setLinks({ school: a, teacher: b }); }
    catch (e) { setMsg(e instanceof Error ? e.message : "Could not load the links."); }
  }, []);
  useEffect(() => { void loadLinks(); }, [loadLinks]);
  const act = async (kind: "school" | "teacher", a: "renew" | "on" | "off") => {
    if (a === "renew" && !window.confirm("Make a NEW link? The old link stops working straight away.")) return;
    try { const l = await EmisService.link(kind, a); setLinks((p) => ({ ...p, [kind]: l })); } catch (e) { setMsg(e instanceof Error ? e.message : "Failed."); }
  };
  const url = (kind: "school" | "teacher") => (links[kind] ? `${origin}/emis/${kind}/${links[kind]!.token}` : "");
  const copy = async (u: string) => { await navigator.clipboard?.writeText(u); setMsg("Link copied."); };
  const box = (kind: "school" | "teacher", title: string, who: string) => (
    <div className="col-lg-6"><Section title={title}>
      <p className="small text-muted">{who}</p>
      <input className="form-control form-control-sm mb-2" readOnly value={url(kind)} onFocus={(e) => e.target.select()} />
      <div className="d-flex gap-2 flex-wrap">
        <button className="btn btn-primary btn-sm" disabled={!links[kind]} onClick={() => void copy(url(kind))}>Copy link</button>
        <a className="btn btn-outline-secondary btn-sm" href={url(kind)} target="_blank" rel="noreferrer">Open</a>
        <button className="btn btn-outline-secondary btn-sm" onClick={() => void act(kind, links[kind]?.active ? "off" : "on")}>{links[kind]?.active ? "Switch off" : "Switch on"}</button>
        <button className="btn btn-outline-danger btn-sm" onClick={() => void act(kind, "renew")}>New link</button>
      </div>
      <p className="small mt-2 mb-0">Status: {links[kind] ? (links[kind]!.active ? <span className="text-success fw-semibold">open</span> : <span className="text-danger fw-semibold">switched off</span>) : "…"}</p>
    </Section></div>);
  return (
    <>
      {msg && <div className="alert alert-info py-2" onAnimationEnd={() => undefined}>{msg}</div>}
      <div className="row g-3">
        {box("school", "School link", "Send to head teachers. They choose their school and send enrolment, teachers, furniture and bank details. To change a return later they need the head teacher's phone number they typed.")}
        {box("teacher", "Teacher link", "Send to teachers and other staff. Each person sends their own record. To change it later they need their Staff ID (or Ghana Card number) and the phone number on their record.")}
      </div>
      <Section title="Collection year">
        <p className="small text-muted">Current year: <strong>{period}</strong>. Starting a new year gives schools and teachers blank forms; everything already sent is kept and can still be viewed by choosing that year at the top.</p>
        <div className="d-flex gap-2" style={{ maxWidth: 380 }}>
          <input className="form-control" placeholder="e.g. 2026/2027" value={newPeriod} onChange={(e) => setNewPeriod(e.target.value)} />
          <button className="btn btn-outline-primary" disabled={!newPeriod.trim()} onClick={async () => { if (!window.confirm(`Start the ${newPeriod} collection year?`)) return; try { const p = await EmisService.setPeriod(newPeriod); setNewPeriod(""); reload(p); } catch (e) { setMsg(e instanceof Error ? e.message : "Failed."); } }}>Set year</button>
        </div>
      </Section>
      <Section title={`Schools on the list (${schools.filter((s) => s.active !== false).length})`}>
        <div className="d-flex gap-2 flex-wrap mb-3">
          <input className="form-control" style={{ maxWidth: 320 }} placeholder="New school name" value={name} onChange={(e) => setName(e.target.value)} />
          <select className="form-select" style={{ maxWidth: 130 }} value={status} onChange={(e) => setStatus(e.target.value as "public" | "private")}><option value="public">Public</option><option value="private">Private</option></select>
          <button className="btn btn-outline-primary" disabled={!name.trim()} onClick={async () => { try { await EmisService.addSchool(name, status); setName(""); reload(); } catch (e) { setMsg(e instanceof Error ? e.message : "Failed."); } }}>Add school</button>
        </div>
        <div className="d-flex gap-2 flex-wrap mb-2">
          <input className="form-control form-control-sm" style={{ maxWidth: 260 }} placeholder="Filter the list…" value={filter} onChange={(e) => setFilter(e.target.value)} />
          {([["", "All"], ["public", "Public"], ["private", "Private"]] as const).map(([k, l]) => (
            <button key={k} type="button" className={`btn btn-sm ${statusFilter === k ? "btn-primary" : "btn-outline-secondary"}`} onClick={() => setStatusFilter(k)}>{l} ({schools.filter((x) => x.active !== false && (!k || x.status === k)).length})</button>
          ))}
        </div>
        <div style={{ maxHeight: 320, overflow: "auto" }}>
          {schools.filter((s) => s.name.toLowerCase().includes(filter.toLowerCase()) && (!statusFilter || s.status === statusFilter)).map((s) => (
            <label key={s.id} className="d-flex align-items-center gap-2 small py-1">
              <input type="checkbox" className="form-check-input mt-0" checked={s.active !== false} onChange={async (e) => { try { await EmisService.setSchoolActive(s.id, e.target.checked); reload(); } catch (er) { setMsg(er instanceof Error ? er.message : "Failed."); } }} />
              <span className="flex-grow-1">{s.name}</span>
              <select className="form-select form-select-sm" style={{ width: 100 }} value={s.status} onClick={(e) => e.stopPropagation()}
                onChange={async (e) => { try { await EmisService.setSchoolStatus(s.id, e.target.value as "public" | "private"); reload(); } catch (er) { setMsg(er instanceof Error ? er.message : "Failed."); } }}>
                <option value="public">Public</option><option value="private">Private</option>
              </select>
            </label>
          ))}
        </div>
        <p className="small text-muted mt-2 mb-0">Untick a school that has closed or merged so it no longer appears on the forms or in the "not sent" list.</p>
      </Section>
    </>
  );
}

/* ================================================================= REPORTS & EXPORTS */
function Reports({ views, staff, period, baseline }: { views: SchoolView[]; staff: StaffRow[]; period: string; baseline?: Baseline }) {
  const [status, setStatus] = useState<"all" | "public" | "private">("all");
  const [busy, setBusy] = useState("");
  const DISTRICT = "Wassa Amenfi Central";
  const sent = views.filter((v) => v.ret && (status === "all" || v.status === status));
  const noEmis = sent.filter((v) => !v.ret!.emis_code).length;
  const noCommunity = sent.filter((v) => v.status === "public" && !v.community).length;
  const heads = sent.filter((v) => staff.some((s) => s.school_id === v.school.id && s.type_of_teacher === "HEADTEACHER")).length;
  const noClassStaff = sent.filter((v) => v.ret && !Object.keys(v.ret.n).some((k) => k.startsWith("tp_") || k.startsWith("tn_"))).length;
  const run = (name: string, fn: () => void) => { setBusy(name); try { fn(); } catch (e) { alert(e instanceof Error ? e.message : "Could not make the file."); } finally { window.setTimeout(() => setBusy(""), 600); } };
  const opts = { views, staff, district: DISTRICT, period, status, baseline };
  const card = (title: string, desc: string, btn: string, key: string, act: () => void, warn: string[]) => (
    <div className="col-lg-6"><div className="actrs-card p-3 h-100 emis-in">
      <h2 className="h6">{title}</h2>
      <p className="small text-muted">{desc}</p>
      {warn.filter(Boolean).length > 0 && <ul className="small text-warning ps-3">{warn.filter(Boolean).map((w) => <li key={w}>{w}</li>)}</ul>}
      <button className="btn btn-primary" disabled={busy === key || sent.length === 0} onClick={() => run(key, act)}>{busy === key ? "Preparing…" : btn}</button>
    </div></div>
  );
  return (
    <>
      <Section title="Which schools?" i={0}>
        <div className="d-flex gap-2 flex-wrap align-items-center">
          {(["all", "public", "private"] as const).map((k) => <button key={k} className={`btn btn-sm ${status === k ? "btn-primary" : "btn-outline-secondary"}`} onClick={() => setStatus(k)}>{k === "all" ? "All schools" : k === "public" ? "Public only" : "Private only"}</button>)}
          <span className="small text-muted ms-2">{sent.length} school return(s) will be included for {period}.</span>
        </div>
      </Section>
      <div className="row g-3">
        {card("RSC Basic Baseline Tool (Excel)", "One workbook with the nine sheets of the RSC baseline tool: Stand-alone schools, School levels, School head, Enrolment by class, Teaching staff by class, School staff by rank, Indiscipline, District Director and Office staff summary. Totals are live Excel formulas.", "Download RSC workbook", "rsc",
          () => downloadRscWorkbook(opts),
          [noEmis ? `${noEmis} school(s) have no EMIS code on their return.` : "", heads < sent.length ? `${sent.length - heads} school(s) have no head-teacher staff record, so their School Head row uses only the name and phone from the school return.` : "", noClassStaff ? `${noClassStaff} school return(s) were sent before the class-by-class teaching staff table existed and show zero teachers by class.` : "", staff.length === 0 ? "No staff records yet: the staff-by-rank, head and office sheets will be empty." : ""])}
        {card("Enrolment by age and class (Excel)", "The census form's section 9 for the whole district: learners by class, age and sex, with totals, an age profile (below, within and above the official age), a school-by-school list, and a sheet for Senior High Schools in the SHS template layout.",
          "Download enrolment by age", "age", () => downloadAgeWorkbook(opts),
          [sent.filter((v) => !v.hasAges).length ? `${sent.filter((v) => !v.hasAges).length} school(s) have not filled the age form yet.` : ""])}
        {card("GSFP - all public KG & primary schools (Excel)", "The Ghana School Feeding Programme data sheet: region, district, school, EMIS code, community and enrolment (KG1 to B6, boys and girls) for every public school with KG or primary, with grand totals.", "Download GSFP sheet", "gsfp",
          () => downloadGsfpWorkbook({ ...opts, status: "public" }),
          [noCommunity ? `${noCommunity} public school(s) have no community written on their return.` : "", noEmis ? `${noEmis} school(s) have no EMIS code on their return.` : ""])}
      </div>
      <Section title="Other downloads" i={2}>
        <p className="small text-muted mb-0">More CSV downloads are on the other tabs: enrolment by circuit (Enrolment), teachers by circuit and retiring staff (Teachers), furniture gaps (Rooms &amp; furniture), full school returns (School returns) and full staff records (Staff records).</p>
      </Section>
    </>
  );
}

/* ================================================================= AGE PROFILE */
function AgeProfile({ views, period }: { views: SchoolView[]; period: string }) {
  const sent = views.filter((v) => v.ret);
  const withAges = sent.filter((v) => v.hasAges);
  const grid: Record<string, { b: number; g: number }> = useMemo(() => ageGrid(views), [views]);
  if (withAges.length === 0) return <Section title="Enrolment by age" i={9}><p className="small text-muted mb-0">No school has filled the age table yet. It appears on the school form under "Enrolment by age".</p></Section>;
  const max = Math.max(1, ...Object.values(grid).map((x) => x.b + x.g));
  const lv = (["kg", "pri", "jhs"] as const).map((k) => {
    const t = { total: 0, under: 0, official: 0, over: 0 };
    withAges.forEach((v) => { const a = v.ages[k]; t.total += a.total; t.under += a.under; t.official += a.official; t.over += a.over; });
    return { k, label: LEVELS.find((l) => l.key === k)!.label, ...t };
  });
  return (
    <>
      <Section title="Age profile by level" i={9} right={<span className="small text-muted">{withAges.length} of {sent.length} schools have filled the age table</span>}>
        <div className="row g-3">
          {lv.map((x) => (
            <div className="col-md-4" key={x.k}>
              <div className="fw-semibold">{x.label} <span className="small text-muted">(official {OFFICIAL_AGE[x.k]![0]}-{OFFICIAL_AGE[x.k]![1]} years)</span></div>
              <div className="my-2"><Bar value={x.official} max={Math.max(1, x.total)} /></div>
              <div className="small d-flex justify-content-between"><span>Within official age: <b>{pct(x.official, x.total)}%</b></span><span>{n0(x.total)} learners</span></div>
              <div className="small d-flex justify-content-between"><span className={x.over ? "text-danger" : ""}>Above: {pct(x.over, x.total)}%</span><span>Below: {pct(x.under, x.total)}%</span></div>
            </div>
          ))}
        </div>
      </Section>
      <Section title="Enrolment by age and class (boys + girls)" i={10} right={<button className="btn btn-outline-primary btn-sm no-print" onClick={() => downloadAgeWorkbook({ views, staff: [], district: "Wassa Amenfi Central", period, status: "all" })}>Download Excel</button>}>
        <div className="table-responsive"><table className="table table-sm text-center mb-0" style={{ fontSize: ".82rem" }}>
          <thead><tr><th className="text-start">Age</th>{AGE_CLASSES.map((c) => <th key={c.key}>{c.label}</th>)}</tr></thead>
          <tbody>
            {AGE_ROWS.map((a) => (
              <tr key={a}><td className="text-start text-nowrap">{ageLabel(a)}</td>
                {AGE_CLASSES.map((c) => { const x = grid[`${c.key}_${a}`]; const t = x ? x.b + x.g : 0; return <td key={c.key} style={t ? { background: `rgba(34,211,238,${0.12 + 0.55 * (t / max)})`, fontWeight: 600 } : undefined}>{t || ""}</td>; })}</tr>
            ))}
            <tr className="fw-bold"><td className="text-start">Total</td>{AGE_CLASSES.map((c) => <td key={c.key}>{AGE_ROWS.reduce((acc, a) => acc + (grid[`${c.key}_${a}`] ? grid[`${c.key}_${a}`].b + grid[`${c.key}_${a}`].g : 0), 0)}</td>)}</tr>
          </tbody></table></div>
      </Section>
    </>
  );
}

/* ================================================================= SENIOR HIGH SCHOOLS */
function ShsProfile({ views }: { views: SchoolView[] }) {
  const shs = views.filter((v) => v.ret && (v.ret.x?.shs === "YES" || Object.keys(v.ret.n).some((k) => k.startsWith("sa_") || k.startsWith("prog_"))));
  if (shs.length === 0) return null;
  const sum = (k: string) => shs.reduce((a, v) => a + (v.ret!.n[k] ?? 0), 0);
  const grade = (g: string, sx: "b" | "g") => SHS_AGES.reduce((a, ag) => a + sum(shsAgeKey(g, ag, sx)), 0);
  const boys = SHS_GRADES.reduce((a, g) => a + shs.reduce((x, v) => x + (v.ret!.n[`${g.key}_b`] ?? 0), 0), 0), girls = SHS_GRADES.reduce((a, g) => a + shs.reduce((x, v) => x + (v.ret!.n[`${g.key}_g`] ?? 0), 0), 0);
  const max = Math.max(1, ...SHS_AGES.flatMap((ag) => SHS_GRADES.map((g) => sum(shsAgeKey(g.key, ag, "b")) + sum(shsAgeKey(g.key, ag, "g")))));
  return (
    <Section title={`Senior High Schools (${shs.length})`} i={11}>
      <div className="row g-3 mb-3">
        <div className="col-6 col-lg-3"><Kpi label="Students" value={n0(boys + girls)} sub={`${n0(boys)} boys · ${n0(girls)} girls`} i={0} /></div>
        <div className="col-6 col-lg-3"><Kpi label="Day / Boarding" value={`${n0(sum("dayb_b") + sum("dayb_g"))} / ${n0(sum("brd_b") + sum("brd_g"))}`} sub="Forms 1 to 3" i={1} /></div>
        <div className="col-6 col-lg-3"><Kpi label="Green / Gold track" value={`${n0(["day_b", "day_g", "brd_b", "brd_g"].reduce((a, k) => a + sum(`trk_green_${k}`), 0))} / ${n0(["day_b", "day_g", "brd_b", "brd_g"].reduce((a, k) => a + sum(`trk_gold_${k}`), 0))}`} sub="Forms 1 and 2" i={2} /></div>
        <div className="col-6 col-lg-3"><Kpi label="Girls who got pregnant" value={SHS_GRADES.reduce((a, g) => a + sum(`preg_${g.key}`), 0)} sub={`${SHS_GRADES.reduce((a, g) => a + sum(`pregret_${g.key}`), 0)} came back`} i={3} /></div>
      </div>
      {max > 0 && <div className="table-responsive"><table className="table table-sm text-center mb-3" style={{ fontSize: ".85rem" }}>
        <thead><tr><th className="text-start" rowSpan={2}>Age</th>{SHS_GRADES.map((g) => <th key={g.key} colSpan={2}>{g.label}</th>)}</tr><tr>{SHS_GRADES.map((g) => <Fragment key={g.key}><th>M</th><th>F</th></Fragment>)}</tr></thead>
        <tbody>
          {SHS_AGES.map((ag) => (
            <tr key={ag}><td className="text-start text-nowrap">{shsAgeLabel(ag)}</td>
              {SHS_GRADES.map((g) => (["b", "g"] as const).map((sx) => { const t = sum(shsAgeKey(g.key, ag, sx)); return <td key={g.key + sx} style={t ? { background: `rgba(139,92,246,${0.12 + 0.5 * (t / max)})`, fontWeight: 600 } : undefined}>{t || ""}</td>; }))}</tr>
          ))}
          <tr className="fw-bold"><td className="text-start">Total</td>{SHS_GRADES.map((g) => <Fragment key={g.key}><td>{grade(g.key, "b")}</td><td>{grade(g.key, "g")}</td></Fragment>)}</tr>
        </tbody></table></div>}
      <div className="table-responsive mb-3"><table className="table table-sm text-center mb-0" style={{ fontSize: ".85rem" }}>
        <thead><tr><th className="text-start" rowSpan={2}>Programme</th>{SHS_GRADES.map((g) => <th key={g.key} colSpan={2}>{g.label}</th>)}<th rowSpan={2}>Total</th></tr><tr>{SHS_GRADES.map((g) => <Fragment key={g.key}><th>M</th><th>F</th></Fragment>)}</tr></thead>
        <tbody>
          {SHS_PROGRAMMES.map((p) => { const cells = SHS_GRADES.map((g) => [sum(progKey(p.key, g.key, "b")), sum(progKey(p.key, g.key, "g"))]); return (
            <tr key={p.key}><td className="text-start">{p.label}</td>{cells.map((c, i) => <Fragment key={i}><td>{c[0]}</td><td>{c[1]}</td></Fragment>)}<td className="fw-semibold">{cells.reduce((a, c) => a + c[0] + c[1], 0)}</td></tr>); })}
        </tbody></table></div>
      <div className="table-responsive"><table className="table table-sm mb-0">
        <thead><tr><th>Attendance and movement</th>{SHS_GRADES.map((g) => <th key={g.key} className="text-end">{g.label}</th>)}<th className="text-end">Total</th></tr></thead>
        <tbody>{SHS_MOVES.map((m) => { const per = SHS_GRADES.map((g) => sum(`mv_${m.key}_${g.key}_b`) + sum(`mv_${m.key}_${g.key}_g`)); return <tr key={m.key}><td>{m.label}</td>{per.map((x, i) => <td key={i} className="text-end">{n0(x)}</td>)}<td className="text-end fw-semibold">{n0(per.reduce((a, b) => a + b, 0))}</td></tr>; })}</tbody></table></div>
    </Section>
  );
}
