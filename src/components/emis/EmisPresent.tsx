import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { CountUp, Ring } from "./EmisBits";
import { LEVELS, NATIONAL_PTR, pct, type Level, type StaffRow } from "@/lib/emisModel";
import { agg, gpi, needSummary, officeIsBaseline, ptr, rankProfile, type Agg, type Baseline, type SchoolView } from "@/lib/emisStats";

const n0 = (x: number) => x.toLocaleString();
const LBL: Record<Level, string> = { kg: "Kindergarten", pri: "Primary", jhs: "Junior High", shs: "Senior High" };
const ratio = (x: number) => (x > 0 ? `${x.toFixed(1)} : 1` : "-");

function Tile({ big, label, i = 0, tone }: { big: ReactNode; label: string; i?: number; tone?: "good" | "bad" | "warn" }) {
  return (
    <div className="tile" style={{ ["--i" as string]: i }}>
      <div className={`big ${tone ?? ""}`}>{big}</div>
      <div className="lbl">{label}</div>
    </div>
  );
}
function Row({ cells, i, tot }: { cells: ReactNode[]; i: number; tot?: boolean }) {
  return <tr className={tot ? "tot" : ""}>{cells.map((c, k) => <td key={k} style={{ ["--i" as string]: i }}>{c}</td>)}</tr>;
}

interface Props { views: SchoolView[]; staff: StaffRow[]; district: string; period: string; onClose: () => void; baseline?: Baseline }

export function EmisPresent({ views, staff, district, period, onClose, baseline }: Props) {
  const sent = useMemo(() => views.filter((v) => v.ret), [views]);
  const pub = useMemo(() => agg(views.filter((v) => v.status === "public")), [views]);
  const priv = useMemo(() => agg(views.filter((v) => v.status === "private")), [views]);
  const all = useMemo(() => agg(views), [views]);
  const need = useMemo(() => needSummary(views), [views]);
  const ranks = useMemo(() => rankProfile(staff, baseline).filter((r) => r.m + r.f > 0), [staff, baseline]);
  const officeLive = staff.filter((s) => s.level_taught === "DEO");
  const officeBase = baseline && officeIsBaseline(staff) ? (Object.values(baseline.office) as [number, number][]).reduce((a: number[], x) => [a[0] + (x[0] ?? 0), a[1] + (x[1] ?? 0)], [0, 0]) : null;
  const office = { m: officeBase ? officeBase[0] : officeLive.filter((s) => s.sex === "MALE").length, f: officeBase ? officeBase[1] : officeLive.filter((s) => s.sex === "FEMALE").length };
  const pupilTeachers = staff.filter((s) => (s.current_rank ?? "").toUpperCase().includes("PUPIL TEACHER")).length;

  const lvTeach = (a: Agg, l: Level) => a.levels[l].m + a.levels[l].f;
  const lvLearn = (a: Agg, l: Level) => a.levels[l].b + a.levels[l].g;
  const totT = (a: Agg) => LEVELS.reduce((s, l) => s + lvTeach(a, l.key), 0);
  const totL = (a: Agg) => LEVELS.reduce((s, l) => s + lvLearn(a, l.key), 0);
  const totProf = (a: Agg) => LEVELS.reduce((s, l) => s + a.levels[l.key].prof, 0);
  const totG = (a: Agg) => LEVELS.reduce((s, l) => s + a.levels[l.key].g, 0);

  const schoolsPub = views.filter((v) => v.status === "public").length;
  const schoolsPriv = views.filter((v) => v.status === "private").length;
  const circuits = new Set(sent.map((v) => v.circuit).filter((c) => c !== "NOT KNOWN YET")).size;

  const enrolSlide = (a: Agg, title: string, extra: ReactNode) => (
    <>
      <h1>{title}</h1>
      <div className="sub">{district} · {period}</div>
      <div className="grid">
        <Tile i={0} big={<CountUp value={totL(a)} />} label="Learners (KG to SHS)" />
        <Tile i={1} big={<CountUp value={pct(totG(a), totL(a))} decimals={1} suffix="%" />} label="Girls" />
        <Tile i={2} big={<CountUp value={a.nur.b + a.nur.g} />} label="Nursery / creche (counted separately)" />
      </div>
      <table>
        <thead><tr><th>Level</th><th>Boys</th><th>Girls</th><th>Total</th><th>Gender parity</th></tr></thead>
        <tbody>
          {LEVELS.map((l, i) => <Row key={l.key} i={i} cells={[LBL[l.key], n0(a.levels[l.key].b), n0(a.levels[l.key].g), n0(lvLearn(a, l.key)), gpi(a.levels[l.key].g, a.levels[l.key].b) || "-"]} />)}
          <Row i={4} tot cells={["TOTAL", n0(LEVELS.reduce((s, l) => s + a.levels[l.key].b, 0)), n0(totG(a)), n0(totL(a)), gpi(totG(a), totL(a) - totG(a)) || "-"]} />
        </tbody>
      </table>
      {extra}
    </>
  );

  const kgShare = pct(priv.levels.kg.b + priv.levels.kg.g, lvLearn(pub, "kg") + lvLearn(priv, "kg"));
  const jhsShare = pct(priv.levels.jhs.b + priv.levels.jhs.g, lvLearn(pub, "jhs") + lvLearn(priv, "jhs"));
  const worst = LEVELS.map((l) => ({ l: l.key, p: ptr(lvLearn(pub, l.key), lvTeach(pub, l.key)) })).filter((x) => x.p > 0).sort((a, b) => b.p / NATIONAL_PTR[b.l] - a.p / NATIONAL_PTR[a.l])[0];
  const totNeed = LEVELS.reduce((s, l) => s + need[l.key].need, 0);
  const totPost = LEVELS.reduce((s, l) => s + need[l.key].post, 0);
  const totShort = LEVELS.reduce((s, l) => s + need[l.key].short, 0);
  const rooms = { kg: all.rooms.kg, pri: all.rooms.pri, jhs: all.rooms.jhs };
  const roomsRows = (["kg", "pri", "jhs"] as ("kg" | "pri" | "jhs")[]).map((l) => ({ l, rooms: rooms[l], learners: lvLearn(all, l) }));
  const withIncident = sent.filter((v) => ["ind1", "ind2", "ind3", "ind4"].some((k) => (v.ret!.x?.[k] ?? "").trim() !== ""));

  const slides: { key: string; node: ReactNode }[] = [
    { key: "title", node: (
      <div style={{ margin: "auto 0" }}>
        <div className="sub" style={{ letterSpacing: ".2em", textTransform: "uppercase" }}>Ghana Education Service</div>
        <h1 style={{ fontSize: "clamp(2rem,6vw,4.4rem)" }}>{district}</h1>
        <div className="sub" style={{ fontSize: "clamp(1rem,2.4vw,1.6rem)" }}>District education data · {period}</div>
        <div className="grid" style={{ marginTop: 24 }}>
          <Tile i={0} big={<CountUp value={views.length} />} label="Schools" />
          <Tile i={1} big={<CountUp value={totL(all)} />} label="Learners" />
          <Tile i={2} big={<CountUp value={totT(all)} />} label="Teachers at post" />
          <Tile i={3} big={<CountUp value={circuits} />} label="Circuits" />
        </div>
      </div>) },
    { key: "schools", node: (
      <>
        <h1>Number of schools</h1><div className="sub">Schools actually running each level (from the returns received)</div>
        <div className="grid">
          <Tile i={0} big={<CountUp value={views.length} />} label="Schools in total" />
          <Tile i={1} big={`${schoolsPub} / ${schoolsPriv}`} label="Public / private" />
          <Tile i={2} big={<CountUp value={circuits} />} label="Education circuits" />
          <Tile i={3} big={`${sent.length}/${views.length}`} label="Returns received" tone={sent.length === views.length ? "good" : "warn"} />
        </div>
        <table><thead><tr><th>Level</th><th>Public</th><th>Private</th><th>Total</th></tr></thead>
          <tbody>{LEVELS.map((l, i) => <Row key={l.key} i={i} cells={[LBL[l.key], pub.levels[l.key].schools, priv.levels[l.key].schools, pub.levels[l.key].schools + priv.levels[l.key].schools]} />)}</tbody></table>
        {schoolsPub + schoolsPriv > sent.length && <div className="note">{views.length - sent.length} school(s) have not yet sent a return, so level counts are for the schools that have.</div>}
      </>) },
    { key: "enrol-pub", node: enrolSlide(pub, "Enrolment by level - public", <div className="note">{pct(totG(pub), totL(pub))}% of public-school learners are girls.</div>) },
    { key: "enrol-priv", node: enrolSlide(priv, "Enrolment by level - private", <div className="note">District total {n0(totL(all))} learners. Private schools hold {kgShare}% of KG enrolment but {jhsShare}% of JHS{kgShare > jhsShare ? " - learners move to public schools by JHS." : "."}</div>) },
    { key: "staff", node: (
      <>
        <h1>Teaching and support staff</h1><div className="sub">{district} · {period}</div>
        <div className="grid">
          <Tile i={0} big={<CountUp value={totT(all)} />} label="Teachers at post" />
          <Tile i={1} big={<CountUp value={all.cta.m + all.cta.f + all.nss.m + all.nss.f} />} label="CTA and NSS support" />
          <Tile i={2} big={<CountUp value={pupilTeachers} />} label="Pupil teachers (staff records)" />
          <Tile i={3} big={<CountUp value={office.m + office.f} />} label="District Education Office staff" />
        </div>
        <table><thead><tr><th>Category</th><th>Male</th><th>Female</th><th>Total</th></tr></thead>
          <tbody>
            <Row i={0} cells={["Teaching staff (schools)", n0(LEVELS.reduce((s, l) => s + all.levels[l.key].m, 0)), n0(LEVELS.reduce((s, l) => s + all.levels[l.key].f, 0)), n0(totT(all))]} />
            <Row i={1} cells={["Community Teaching Assistants", all.cta.m, all.cta.f, all.cta.m + all.cta.f]} />
            <Row i={2} cells={["National Service personnel", all.nss.m, all.nss.f, all.nss.m + all.nss.f]} />
            <Row i={3} cells={["District Education Office", office.m, office.f, office.m + office.f]} />
          </tbody></table>
      </>) },
    { key: "level-rank", node: (
      <>
        <h1>Teaching staff by level and rank</h1><div className="sub">Levels from the school returns; ranks from the staff records ({n0(staff.length)} received)</div>
        <div style={{ display: "grid", gap: 22, gridTemplateColumns: "repeat(auto-fit,minmax(300px,1fr))" }}>
          <table><thead><tr><th>Level</th><th>Male</th><th>Female</th><th>Total</th></tr></thead>
            <tbody>{LEVELS.map((l, i) => <Row key={l.key} i={i} cells={[LBL[l.key], all.levels[l.key].m, all.levels[l.key].f, lvTeach(all, l.key)]} />)}
              <Row i={4} tot cells={["TOTAL", LEVELS.reduce((s, l) => s + all.levels[l.key].m, 0), LEVELS.reduce((s, l) => s + all.levels[l.key].f, 0), totT(all)]} /></tbody></table>
          <table><thead><tr><th>Rank</th><th>Male</th><th>Female</th><th>Total</th></tr></thead>
            <tbody>{ranks.length === 0 ? <Row i={0} cells={["No staff records yet", "", "", ""]} /> : ranks.map((r, i) => <Row key={r.label} i={i} cells={[r.label, r.m, r.f, r.m + r.f]} />)}</tbody></table>
        </div>
        {all.levels.kg.m + all.levels.kg.f > 0 && <div className="note">Only {all.levels.kg.m} of {all.levels.kg.m + all.levels.kg.f} kindergarten teachers are male; {all.levels.jhs.m} of {all.levels.jhs.m + all.levels.jhs.f} JHS teachers are male.</div>}
      </>) },
    { key: "ratios", node: (
      <>
        <h1>Trained teachers, PTR and PTTR (public)</h1><div className="sub">Pupil-teacher ratio (PTR) and pupil-trained-teacher ratio (PTTR) against the national standard</div>
        <table><thead><tr><th>Level</th><th>% trained</th><th>PTR</th><th>PTTR</th><th>National PTR</th></tr></thead>
          <tbody>
            {LEVELS.map((l, i) => { const t = lvTeach(pub, l.key), p = ptr(lvLearn(pub, l.key), t); return (
              <Row key={l.key} i={i} cells={[LBL[l.key], t ? `${pct(pub.levels[l.key].prof, t)}%` : "-", <span key="p" className={p > NATIONAL_PTR[l.key] ? "bad" : p > 0 ? "good" : ""}>{ratio(p)}</span>, ratio(ptr(lvLearn(pub, l.key), pub.levels[l.key].prof)), `${NATIONAL_PTR[l.key]} : 1`]} />); })}
            <Row i={4} tot cells={["DISTRICT", `${pct(totProf(pub), totT(pub))}%`, ratio(ptr(totL(pub), totT(pub))), ratio(ptr(totL(pub), totProf(pub))), "-"]} />
          </tbody></table>
        {worst && <div className="note">{LBL[worst.l]} is the pressure point at {ratio(worst.p)} against the national {NATIONAL_PTR[worst.l]} : 1.</div>}
      </>) },
    { key: "need", node: (
      <>
        <h1>Teacher deficit</h1><div className="sub">Need worked out from national PTR standards, with one teacher per class as the floor</div>
        <div className="grid">
          <Tile i={0} big={<CountUp value={totPost} />} label="Teachers at post" />
          <Tile i={1} big={<CountUp value={totNeed} />} label="Teachers needed" />
          <Tile i={2} big={<CountUp value={totShort} />} label="Shortfall (school by school)" tone={totShort ? "bad" : "good"} />
          <Tile i={3} big={`${ptr(totL(all), totT(all)).toFixed(0)} : 1`} label="District pupil-teacher ratio" />
        </div>
        <table><thead><tr><th>Level</th><th>At post</th><th>Needed</th><th>Short</th><th>Surplus</th></tr></thead>
          <tbody>{LEVELS.map((l, i) => <Row key={l.key} i={i} cells={[LBL[l.key], need[l.key].post, need[l.key].need, <span key="s" className={need[l.key].short ? "bad" : ""}>{need[l.key].short}</span>, need[l.key].surplus]} />)}</tbody></table>
        <div className="note">Shortfall and surplus are counted school by school, so a surplus at one school does not hide a shortage at another.</div>
      </>) },
    { key: "infra", node: (
      <>
        <h1>School infrastructure and learning resources</h1><div className="sub">From the school returns ({sent.length} schools)</div>
        <table><thead><tr><th>Level</th><th>Rooms</th><th>Pupils</th><th>Pupils per room</th></tr></thead>
          <tbody>{roomsRows.map((r, i) => <Row key={r.l} i={i} cells={[LBL[r.l], n0(r.rooms), n0(r.learners), r.rooms ? (r.learners / r.rooms).toFixed(1) : "-"]} />)}
            <Row i={3} tot cells={["TOTAL", n0(rooms.kg + rooms.pri + rooms.jhs), n0(roomsRows.reduce((s, r) => s + r.learners, 0)), rooms.kg + rooms.pri + rooms.jhs ? (roomsRows.reduce((s, r) => s + r.learners, 0) / (rooms.kg + rooms.pri + rooms.jhs)).toFixed(1) : "-"]} /></tbody></table>
        <div className="grid" style={{ marginTop: 18 }}>
          <Tile i={0} big={<CountUp value={all.desks.hex} />} label="KG hexagonal desks" />
          <Tile i={1} big={<CountUp value={all.desks.dual} />} label="Primary dual desks" />
          <Tile i={2} big={<CountUp value={all.desks.mono} />} label="JHS mono desks" />
          <Tile i={3} big={`${n0(all.desks.chairs)} / ${n0(all.desks.tables)}`} label="Teachers' chairs / tables" />
        </div>
        {lvLearn(all, "kg") > 0 && <div className="note">KG hexagonal desks seat about {Math.round(pct(all.desks.hex * 6, lvLearn(all, "kg")))}% of KG enrolment (6 per desk).</div>}
      </>) },
    { key: "also", node: (
      <>
        <h1>Also reported by schools</h1><div className="sub">{district} · {period}</div>
        <div style={{ display: "flex", gap: 28, flexWrap: "wrap", alignItems: "center", margin: "10px 0 22px" }}>
          <Ring size={170} value={pct(pub.email, pub.returned)} color="#22d3ee" sub="public schools with e-mail" />
          <Ring size={170} value={pct(pub.gsfp, pub.returned)} color="#f59e0b" sub="public schools on school feeding" />
          <Ring size={170} value={pct(sent.length, views.length)} color="#4ade80" sub="returns received" />
        </div>
        <div className="grid">
          <Tile i={0} big={`${pub.email} of ${pub.returned}`} label="Public schools with an institutional e-mail" />
          <Tile i={1} big={`${pub.gsfp} of ${pub.returned}`} label="Public schools benefiting from school feeding" />
          <Tile i={2} big={withIncident.length === 0 ? "None" : withIncident.length} label="Schools reporting indiscipline" tone={withIncident.length ? "warn" : "good"} />
        </div>
        {withIncident.length > 0 && <div className="note">{withIncident.slice(0, 6).map((v) => v.school.name).join(" · ")}{withIncident.length > 6 ? " …" : ""}</div>}
      </>) },
    { key: "end", node: (
      <div style={{ margin: "auto 0", textAlign: "center" }}>
        <h1 style={{ fontSize: "clamp(2rem,6vw,4rem)" }}>Thank you</h1>
        <div className="sub">{district} District Education Directorate · {period}</div>
        <div style={{ display: "flex", gap: 30, justifyContent: "center", flexWrap: "wrap", marginTop: 26 }}>
          <Ring size={150} value={pct(totG(all), totL(all))} color="#ec4899" sub="girls" />
          <Ring size={150} value={pct(totProf(all), totT(all))} color="#22d3ee" sub="teachers trained" />
          <Ring size={150} value={pct(sent.length, views.length)} color="#4ade80" sub="returns in" />
        </div>
      </div>) },
  ];

  const [i, setI] = useState(0);
  const [dir, setDir] = useState<"fwd" | "back">("fwd");
  const [auto, setAuto] = useState(false);
  const host = useRef<HTMLDivElement>(null);
  const go = useCallback((to: number) => {
    setI((cur) => { const nx = Math.max(0, Math.min(slides.length - 1, to)); setDir(nx >= cur ? "fwd" : "back"); return nx; });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slides.length]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowRight" || e.key === "PageDown" || e.key === " ") { e.preventDefault(); go(i + 1); }
      else if (e.key === "ArrowLeft" || e.key === "PageUp") go(i - 1);
      else if (e.key === "Home") go(0);
      else if (e.key === "End") go(slides.length - 1);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [i, go, onClose, slides.length]);

  useEffect(() => {
    if (!auto) return;
    const id = window.setTimeout(() => { if (i >= slides.length - 1) setAuto(false); else go(i + 1); }, 9000);
    return () => window.clearTimeout(id);
  }, [auto, i, go, slides.length]);

  const fullscreen = () => { const el = host.current; if (!el) return; if (document.fullscreenElement) void document.exitFullscreen(); else void el.requestFullscreen?.(); };

  return (
    <div className="emis-pres" ref={host} role="dialog" aria-label="District presentation">
      <div className="prog" style={{ width: `${((i + 1) / slides.length) * 100}%` }} />
      <div key={slides[i].key} className={`slide ${dir === "back" ? "back" : ""}`} onClick={() => go(i + 1)}>{slides[i].node}</div>
      <div className="nav" onClick={(e) => e.stopPropagation()}>
        <button className="pbtn" onClick={() => go(i - 1)} disabled={i === 0}>←</button>
        <div className="dots">{slides.map((s, k) => <button key={s.key} className={k === i ? "on" : ""} aria-label={`Slide ${k + 1}`} onClick={() => go(k)} />)}</div>
        <button className="pbtn" onClick={() => setAuto(!auto)}>{auto ? "Pause" : "Auto-play"}</button>
        <button className="pbtn" onClick={fullscreen}>Full screen</button>
        <button className="pbtn" onClick={() => go(i + 1)} disabled={i === slides.length - 1}>→</button>
        <button className="pbtn" onClick={onClose}>Close</button>
      </div>
    </div>
  );
}
