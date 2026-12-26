import { useEffect, useMemo, useState } from "react";
import { useCloudAuth } from "@contexts/CloudAuthContext";
import { rest } from "@/lib/supabaseClient";
import { CloudClassService } from "@services/cloud/ClassService";
import type { ClassRow } from "@/types/database";
import {
  DEFAULT_THRESHOLDS, analyse, atRisk, bandFor, downloadCsv, fmt, genderComparison, gradeDistribution, learnerTrend,
  movers, ordinal, subjectTrends, termLabel, type PBundle, type Thresholds, type TermResult,
} from "@/lib/performance";

type Tab = "rankings" | "trends" | "areas" | "insights";

/* ------------------------------------------------------------------ small charts */
const COLORS = ["#1f6feb", "#e0a100", "#2a9d57", "#c8424f", "#7a5cff", "#17a2b8"];

function TrendChart({ labels, series, height = 190 }: { labels: string[]; series: { name: string; values: (number | null)[] }[]; height?: number }) {
  const W = 560, H = height, padL = 34, padR = 12, padT = 12, padB = 34;
  const n = labels.length;
  if (n === 0) return <p className="text-muted small mb-0">No data yet.</p>;
  const x = (i: number) => (n === 1 ? (padL + (W - padR)) / 2 : padL + (i * (W - padL - padR)) / (n - 1));
  const y = (v: number) => padT + (1 - Math.max(0, Math.min(100, v)) / 100) * (H - padT - padB);
  return (
    <div style={{ width: "100%", overflowX: "auto" }}>
      <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", minWidth: 320, height: "auto" }} role="img">
        {[0, 25, 50, 75, 100].map((g) => (
          <g key={g}>
            <line x1={padL} x2={W - padR} y1={y(g)} y2={y(g)} stroke="currentColor" strokeOpacity={0.12} />
            <text x={padL - 6} y={y(g) + 4} fontSize={10} textAnchor="end" fill="currentColor" fillOpacity={0.6}>{g}</text>
          </g>
        ))}
        {labels.map((l, i) => (
          <text key={i} x={x(i)} y={H - 12} fontSize={10} textAnchor="middle" fill="currentColor" fillOpacity={0.7}>{l}</text>
        ))}
        {series.map((s, si) => {
          const pts = s.values.map((v, i) => (v === null ? null : { x: x(i), y: y(v), v }));
          const path = pts.filter(Boolean).map((p, i) => `${i === 0 ? "M" : "L"}${(p as { x: number }).x},${(p as { y: number }).y}`).join(" ");
          const c = COLORS[si % COLORS.length];
          return (
            <g key={s.name}>
              <path d={path} fill="none" stroke={c} strokeWidth={2.5} strokeLinejoin="round" />
              {pts.map((p, i) => p && (
                <g key={i}>
                  <circle cx={p.x} cy={p.y} r={4} fill={c} />
                  <text x={p.x} y={p.y - 8} fontSize={10} textAnchor="middle" fill="currentColor">{p.v.toFixed(1)}</text>
                </g>
              ))}
            </g>
          );
        })}
      </svg>
      {series.length > 1 && (
        <div className="d-flex flex-wrap gap-3 small mt-1">
          {series.map((s, i) => (
            <span key={s.name}><span style={{ display: "inline-block", width: 10, height: 10, borderRadius: 3, background: COLORS[i % COLORS.length], marginRight: 5 }} />{s.name}</span>
          ))}
        </div>
      )}
    </div>
  );
}

function Delta({ v }: { v: number | null }) {
  if (v === null) return <span className="text-muted">-</span>;
  if (Math.abs(v) < 0.05) return <span className="text-muted">0.0</span>;
  return <span className={v > 0 ? "text-success fw-semibold" : "text-danger fw-semibold"}>{v > 0 ? "▲" : "▼"} {Math.abs(v).toFixed(1)}</span>;
}

function Bar({ value, color = "#1f6feb" }: { value: number | null; color?: string }) {
  const pct = value === null ? 0 : Math.max(0, Math.min(100, value));
  return (
    <div style={{ background: "rgba(128,128,128,.2)", borderRadius: 4, height: 8, width: "100%", minWidth: 60 }}>
      <div style={{ width: `${pct}%`, height: 8, borderRadius: 4, background: color }} />
    </div>
  );
}

function Medal({ pos }: { pos: number | null }) {
  if (pos === null) return <span className="text-muted">-</span>;
  const cls = pos === 1 ? "text-bg-warning" : pos === 2 ? "text-bg-secondary" : pos === 3 ? "text-bg-danger" : "text-bg-light border";
  return <span className={`badge ${cls}`} style={{ minWidth: 34 }}>{ordinal(pos)}</span>;
}

/* ------------------------------------------------------------------ page */
export function CloudPerformance() {
  const { profile } = useCloudAuth();
  const [classes, setClasses] = useState<ClassRow[]>([]);
  const [classId, setClassId] = useState("");
  const [bundle, setBundle] = useState<PBundle | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("rankings");
  const [termId, setTermId] = useState("");
  const [view, setView] = useState("overall");
  const [learnerId, setLearnerId] = useState("");
  const [thr, setThr] = useState<Thresholds>(DEFAULT_THRESHOLDS);

  useEffect(() => {
    if (!profile?.school_id) return;
    CloudClassService.list(undefined, profile.school_id)
      .then((all) => {
        const mine = CloudClassService.forRole(all, profile).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
        setClasses(mine);
        if (mine.length > 0) setClassId((c) => c || mine[0].id);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Could not load classes."));
  }, [profile?.school_id, profile?.id, profile?.role]);

  useEffect(() => {
    if (!classId) return;
    let cancelled = false;
    setLoading(true); setError(null); setBundle(null);
    rest.rpc<PBundle>("performance_bundle", { p_class_id: classId })
      .then((b) => { if (!cancelled) setBundle(b); })
      .catch((e) => { if (!cancelled) setError(e instanceof Error ? e.message : "Could not load the performance data."); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [classId]);

  const analysis = useMemo(() => (bundle ? analyse(bundle) : null), [bundle]);
  const className = classes.find((c) => c.id === classId)?.name ?? "";

  // default term = newest term with data; keep the choice when it is still valid
  useEffect(() => {
    if (!analysis) return;
    if (!analysis.terms.some((t) => t.term.id === termId)) {
      setTermId(analysis.terms.length ? analysis.terms[analysis.terms.length - 1].term.id : "");
    }
    setView("overall");
    setLearnerId((l) => (bundle?.students.some((s) => s.id === l) ? l : ""));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [analysis]);

  const current: TermResult | undefined = analysis?.terms.find((t) => t.term.id === termId);
  const levelId = bundle?.class?.level_id ?? null;

  return (
    <div>
      <div className="d-flex flex-wrap align-items-end justify-content-between gap-3 mb-3 no-print">
        <div>
          <h1 className="h4 mb-1">Performance analysis</h1>
          <p className="text-muted mb-0 small">Rankings, term-on-term trends and learning-area analysis for one class, worked out from the scores already entered.</p>
        </div>
        <div style={{ minWidth: 220 }}>
          <label className="form-label small mb-1">Class</label>
          <select className="form-select" value={classId} onChange={(e) => setClassId(e.target.value)}>
            {classes.length === 0 && <option value="">No class available</option>}
            {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
      </div>

      {error && <div className="alert alert-danger">{error}</div>}
      {loading && <p className="text-muted">Loading the class results…</p>}

      {analysis && analysis.terms.length === 0 && !loading && (
        <div className="actrs-card p-4 text-center text-muted">This class has no learners with scores yet.</div>
      )}

      {analysis && analysis.terms.length > 0 && bundle && (
        <>
          <ul className="nav nav-tabs mb-3 no-print">
            {([["rankings", "Rankings"], ["trends", "Trends"], ["areas", "Learning areas"], ["insights", "Insights"]] as [Tab, string][]).map(([k, l]) => (
              <li className="nav-item" key={k}>
                <button className={`nav-link ${tab === k ? "active" : ""}`} onClick={() => setTab(k)}>{l}</button>
              </li>
            ))}
          </ul>

          {/* ======================================================= RANKINGS */}
          {tab === "rankings" && current && (
            <div className="actrs-card p-3">
              <div className="d-flex flex-wrap gap-3 align-items-end mb-3 no-print">
                <div>
                  <label className="form-label small mb-1">Term</label>
                  <select className="form-select" value={termId} onChange={(e) => setTermId(e.target.value)}>
                    {[...analysis.terms].reverse().map((t) => <option key={t.term.id} value={t.term.id}>{termLabel(t.term)}</option>)}
                  </select>
                </div>
                <div>
                  <label className="form-label small mb-1">Rank by</label>
                  <select className="form-select" value={view} onChange={(e) => setView(e.target.value)}>
                    <option value="overall">All subjects together (overall)</option>
                    {current.subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                </div>
                <div className="ms-auto d-flex gap-2">
                  <button className="btn btn-outline-primary btn-sm" onClick={() => exportRanking(current, view, className, levelId, bundle)}>Download CSV</button>
                  <button className="btn btn-outline-secondary btn-sm" onClick={() => window.print()}>Print</button>
                </div>
              </div>
              <h2 className="h6 mb-1">{className} · {termLabel(current.term)} · {view === "overall" ? "Overall ranking" : `${current.subjects.find((s) => s.id === view)?.name} ranking`}</h2>
              <p className="small text-muted">
                {current.scoredLearners} of {current.rosterSize} learners scored · class average {fmt(current.classAverage)}
              </p>
              <div className="table-responsive">
                {view === "overall" ? (
                  <table className="table table-sm align-middle">
                    <thead>
                      <tr>
                        <th>Pos.</th><th>Learner</th>
                        {current.subjects.map((s) => <th key={s.id} className="text-center" title={s.name}>{s.short_name || s.name}</th>)}
                        <th className="text-center">Total</th><th className="text-center">Average</th><th className="text-center">Grade</th>
                      </tr>
                    </thead>
                    <tbody>
                      {current.rows.map((r) => (
                        <tr key={r.studentId}>
                          <td><Medal pos={r.position} /></td>
                          <td className="fw-semibold">{r.name}</td>
                          {current.subjects.map((s) => <td key={s.id} className="text-center">{r.totals[s.id] ?? "-"}</td>)}
                          <td className="text-center">{r.count ? r.total : "-"}</td>
                          <td className="text-center fw-semibold">{fmt(r.average)}</td>
                          <td className="text-center">{r.grade?.code ?? "-"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <table className="table table-sm align-middle">
                    <thead><tr><th>Pos.</th><th>Learner</th><th className="text-center">SBA</th><th className="text-center">Exam</th><th className="text-center">Total</th><th className="text-center">Grade</th></tr></thead>
                    <tbody>
                      {[...current.rows]
                        .sort((a, b) => (a.subjectPos[view] ?? 9999) - (b.subjectPos[view] ?? 9999) || a.name.localeCompare(b.name))
                        .map((r) => (
                          <tr key={r.studentId}>
                            <td><Medal pos={r.subjectPos[view] ?? null} /></td>
                            <td className="fw-semibold">{r.name}</td>
                            <td className="text-center">{r.sba[view] ?? "-"}</td>
                            <td className="text-center">{r.exam[view] ?? "-"}</td>
                            <td className="text-center fw-semibold">{r.totals[view] ?? "-"}</td>
                            <td className="text-center">{bandFor(r.totals[view] ?? null, bundle.bands, levelId)?.code ?? "-"}</td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          )}

          {/* ======================================================= TRENDS */}
          {tab === "trends" && (
            <>
              <div className="actrs-card p-3 mb-3">
                <h2 className="h6">Class average, term after term</h2>
                <TrendChart labels={analysis.terms.map((t) => termLabel(t.term))} series={[{ name: "Class average", values: analysis.terms.map((t) => t.classAverage) }]} />
                <div className="table-responsive mt-2">
                  <table className="table table-sm mb-0">
                    <thead><tr><th>Term</th><th className="text-center">Learners scored</th><th className="text-center">Class average</th><th className="text-center">Change</th><th className="text-center">Top learner</th></tr></thead>
                    <tbody>
                      {analysis.terms.map((t, i) => (
                        <tr key={t.term.id}>
                          <td>{termLabel(t.term)}</td>
                          <td className="text-center">{t.scoredLearners} / {t.rosterSize}</td>
                          <td className="text-center fw-semibold">{fmt(t.classAverage)}</td>
                          <td className="text-center"><Delta v={i > 0 && t.classAverage !== null && analysis.terms[i - 1].classAverage !== null ? t.classAverage - (analysis.terms[i - 1].classAverage as number) : null} /></td>
                          <td className="text-center small">{t.rows[0]?.position ? `${t.rows[0].name} (${fmt(t.rows[0].average)})` : "-"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="actrs-card p-3">
                <div className="d-flex flex-wrap gap-3 align-items-end mb-2">
                  <h2 className="h6 mb-0 me-auto">One learner, term after term</h2>
                  <select className="form-select" style={{ maxWidth: 320 }} value={learnerId} onChange={(e) => setLearnerId(e.target.value)}>
                    <option value="">Choose a learner…</option>
                    {bundle.students.map((s) => <option key={s.id} value={s.id}>{s.full_name}</option>)}
                  </select>
                </div>
                {!learnerId ? <p className="text-muted small mb-0">Pick a learner to see their average, position and every subject across all the terms on file.</p> : (() => {
                  const pts = learnerTrend(bundle, analysis, learnerId);
                  if (pts.length === 0) return <p className="text-muted small mb-0">No scores on file for this learner.</p>;
                  const subs = bundle.subjects.filter((s) => pts.some((p) => p.subjects[s.id] !== undefined && p.subjects[s.id] !== null));
                  return (
                    <>
                      <TrendChart
                        labels={pts.map((p) => termLabel(p.term))}
                        series={[
                          { name: "Learner average", values: pts.map((p) => p.average) },
                          { name: "Class average", values: pts.map((p) => analysis.terms.find((t) => t.term.id === p.term.id)?.classAverage ?? null) },
                        ]}
                      />
                      <div className="table-responsive mt-2">
                        <table className="table table-sm mb-0">
                          <thead><tr><th>Subject</th>{pts.map((p) => <th key={p.term.id} className="text-center">{termLabel(p.term)}</th>)}<th className="text-center">Change</th></tr></thead>
                          <tbody>
                            {subs.map((s) => {
                              const vals = pts.map((p) => p.subjects[s.id] ?? null);
                              const have = vals.filter((v): v is number => v !== null);
                              return (
                                <tr key={s.id}>
                                  <td>{s.name}</td>
                                  {vals.map((v, i) => <td key={i} className="text-center">{v ?? "-"}</td>)}
                                  <td className="text-center"><Delta v={have.length > 1 ? have[have.length - 1] - have[have.length - 2] : null} /></td>
                                </tr>
                              );
                            })}
                            <tr className="fw-semibold">
                              <td>Average</td>{pts.map((p) => <td key={p.term.id} className="text-center">{fmt(p.average)}</td>)}
                              <td className="text-center"><Delta v={pts.length > 1 ? (pts[pts.length - 1].average as number) - (pts[pts.length - 2].average as number) : null} /></td>
                            </tr>
                            <tr>
                              <td>Position in class</td>{pts.map((p) => <td key={p.term.id} className="text-center">{p.position ? `${ordinal(p.position)} of ${p.classSize}` : "-"}</td>)}<td />
                            </tr>
                          </tbody>
                        </table>
                      </div>
                    </>
                  );
                })()}
              </div>
            </>
          )}

          {/* ======================================================= LEARNING AREAS */}
          {tab === "areas" && (() => {
            const st = subjectTrends(analysis, thr);
            const good = st.filter((s) => s.status === "commendable");
            const bad = st.filter((s) => s.status === "attention").sort((a, b) => (a.latest ?? 0) - (b.latest ?? 0));
            return (
              <>
                <div className="actrs-card p-3 mb-3 no-print">
                  <div className="row g-3 align-items-end">
                    <div className="col-6 col-md-3"><label className="form-label small mb-1">Commendable from (average)</label>
                      <input type="number" className="form-control" value={thr.commendable} onChange={(e) => setThr({ ...thr, commendable: Number(e.target.value) || 0 })} /></div>
                    <div className="col-6 col-md-3"><label className="form-label small mb-1">Needs attention below</label>
                      <input type="number" className="form-control" value={thr.attention} onChange={(e) => setThr({ ...thr, attention: Number(e.target.value) || 0 })} /></div>
                    <div className="col-6 col-md-3"><label className="form-label small mb-1">…or drop of</label>
                      <input type="number" className="form-control" value={thr.drop} onChange={(e) => setThr({ ...thr, drop: Number(e.target.value) || 0 })} /></div>
                    <div className="col-6 col-md-3 small text-muted">Compared with the previous term. Change the levels to suit your school.</div>
                  </div>
                </div>
                <div className="row g-3 mb-3">
                  <div className="col-md-6">
                    <div className="actrs-card p-3 h-100">
                      <h2 className="h6 text-success">Commendable learning areas</h2>
                      {good.length === 0 ? <p className="text-muted small mb-0">None at the moment.</p> : (
                        <ul className="mb-0 ps-3">{good.map((s) => <li key={s.subjectId}><strong>{s.name}</strong> - average {fmt(s.latest)} <Delta v={s.change} /></li>)}</ul>
                      )}
                    </div>
                  </div>
                  <div className="col-md-6">
                    <div className="actrs-card p-3 h-100">
                      <h2 className="h6 text-danger">Learning areas needing attention</h2>
                      {bad.length === 0 ? <p className="text-muted small mb-0">None - well done.</p> : (
                        <ul className="mb-0 ps-3">{bad.map((s) => <li key={s.subjectId}><strong>{s.name}</strong> - average {fmt(s.latest)} <Delta v={s.change} /><div className="small text-muted">{s.reason}</div></li>)}</ul>
                      )}
                    </div>
                  </div>
                </div>
                <div className="actrs-card p-3">
                  <div className="d-flex justify-content-between align-items-center mb-2">
                    <h2 className="h6 mb-0">Term-on-term subject averages</h2>
                    <button className="btn btn-outline-primary btn-sm no-print" onClick={() => downloadCsv(`${className}-learning-areas.csv`, [
                      ["Subject", ...analysis.terms.map((t) => termLabel(t.term)), "Change", "Status"],
                      ...st.map((s) => [s.name, ...s.series.map((x) => (x.average === null ? "" : round(x.average))), s.change === null ? "" : round(s.change), s.status]),
                    ])}>Download CSV</button>
                  </div>
                  <div className="table-responsive">
                    <table className="table table-sm align-middle mb-0">
                      <thead>
                        <tr><th>Learning area</th>{analysis.terms.map((t) => <th key={t.term.id} className="text-center">{termLabel(t.term)}</th>)}<th className="text-center">Change</th><th className="text-center">Pass rate</th><th style={{ minWidth: 90 }}>Latest</th><th>Status</th></tr>
                      </thead>
                      <tbody>
                        {st.map((s) => (
                          <tr key={s.subjectId}>
                            <td className="fw-semibold">{s.name}</td>
                            {s.series.map((x) => <td key={x.term.id} className="text-center">{fmt(x.average)}</td>)}
                            <td className="text-center"><Delta v={s.change} /></td>
                            <td className="text-center">{fmt([...s.series].reverse().find((x) => x.passRate !== null)?.passRate ?? null, 0)}%</td>
                            <td><Bar value={s.latest} color={s.status === "attention" ? "#c8424f" : s.status === "commendable" ? "#2a9d57" : "#e0a100"} /></td>
                            <td><span className={`badge ${s.status === "commendable" ? "text-bg-success" : s.status === "attention" ? "text-bg-danger" : "text-bg-warning"}`}>
                              {s.status === "commendable" ? "Commendable" : s.status === "attention" ? "Needs attention" : "Satisfactory"}</span></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <p className="small text-muted mt-2 mb-0">Pass rate = share of learners scoring 50 or more in the latest term that has scores.</p>
                </div>
              </>
            );
          })()}

          {/* ======================================================= INSIGHTS */}
          {tab === "insights" && (() => {
            const last = analysis.terms[analysis.terms.length - 1];
            const mv = movers(analysis);
            const risk = atRisk(analysis, thr);
            const dist = gradeDistribution(last.rows);
            const gen = genderComparison(last);
            const maxDist = Math.max(1, ...dist.map((d) => d.count));
            const st = subjectTrends(analysis, thr);
            return (
              <div className="row g-3">
                <div className="col-12"><p className="text-muted small mb-0">Based on the latest term with scores: <strong>{termLabel(last.term)}</strong>.</p></div>

                <div className="col-md-6"><div className="actrs-card p-3 h-100">
                  <h2 className="h6">Top performers</h2>
                  <ol className="mb-0 ps-3">{last.rows.filter((r) => r.position !== null).slice(0, 5).map((r) => <li key={r.studentId}>{r.name} <span className="text-muted">- {fmt(r.average)} ({r.grade?.code ?? "-"})</span></li>)}</ol>
                </div></div>

                <div className="col-md-6"><div className="actrs-card p-3 h-100">
                  <h2 className="h6">Grade distribution</h2>
                  {dist.length === 0 ? <p className="text-muted small mb-0">No grades yet.</p> : dist.map((d) => (
                    <div key={d.code} className="d-flex align-items-center gap-2 mb-1">
                      <span style={{ width: 70 }} className="small" title={d.label}>{d.code}</span>
                      <div className="flex-grow-1"><Bar value={(d.count / maxDist) * 100} /></div>
                      <span className="small" style={{ width: 28 }}>{d.count}</span>
                    </div>
                  ))}
                </div></div>

                <div className="col-md-6"><div className="actrs-card p-3 h-100">
                  <h2 className="h6 text-success">Most improved {mv.to ? `(${termLabel(mv.from!)} → ${termLabel(mv.to)})` : ""}</h2>
                  {mv.improvers.length === 0 ? <p className="text-muted small mb-0">Needs two terms of scores.</p> :
                    <ul className="mb-0 ps-3">{mv.improvers.map((m) => <li key={m.studentId}>{m.name} <Delta v={m.change} /> <span className="text-muted small">({fmt(m.from)} → {fmt(m.to)})</span></li>)}</ul>}
                </div></div>

                <div className="col-md-6"><div className="actrs-card p-3 h-100">
                  <h2 className="h6 text-danger">Biggest declines</h2>
                  {mv.decliners.length === 0 ? <p className="text-muted small mb-0">No declines, or only one term of scores.</p> :
                    <ul className="mb-0 ps-3">{mv.decliners.map((m) => <li key={m.studentId}>{m.name} <Delta v={m.change} /> <span className="text-muted small">({fmt(m.from)} → {fmt(m.to)})</span></li>)}</ul>}
                </div></div>

                <div className="col-12"><div className="actrs-card p-3">
                  <h2 className="h6">Learners who need support ({risk.length})</h2>
                  {risk.length === 0 ? <p className="text-muted small mb-0">No learner is flagged.</p> : (
                    <div className="table-responsive"><table className="table table-sm mb-0">
                      <thead><tr><th>Learner</th><th className="text-center">Average</th><th>Why</th></tr></thead>
                      <tbody>{risk.map((r) => <tr key={r.studentId}><td className="fw-semibold">{r.name}</td><td className="text-center">{fmt(r.average)}</td><td className="small">{r.reasons.join("; ")}</td></tr>)}</tbody>
                    </table></div>
                  )}
                </div></div>

                <div className="col-md-6"><div className="actrs-card p-3 h-100">
                  <h2 className="h6">Girls and boys</h2>
                  <table className="table table-sm mb-0"><thead><tr><th></th><th className="text-center">Learners</th><th className="text-center">Average</th></tr></thead>
                    <tbody>{gen.map((g) => <tr key={g.gender}><td>{g.gender}</td><td className="text-center">{g.learners}</td><td className="text-center fw-semibold">{fmt(g.average)}</td></tr>)}</tbody></table>
                </div></div>

                <div className="col-md-6"><div className="actrs-card p-3 h-100">
                  <h2 className="h6">Strongest and weakest subjects</h2>
                  {st.length === 0 ? <p className="text-muted small mb-0">No data.</p> : (
                    <>
                      <p className="mb-1 small"><span className="text-success fw-semibold">Strongest:</span> {st[0].name} ({fmt(st[0].latest)})</p>
                      <p className="mb-1 small"><span className="text-danger fw-semibold">Weakest:</span> {st[st.length - 1].name} ({fmt(st[st.length - 1].latest)})</p>
                      <p className="mb-0 small text-muted">Spread between them: {fmt((st[0].latest ?? 0) - (st[st.length - 1].latest ?? 0))} points.</p>
                    </>
                  )}
                </div></div>

                <div className="col-12"><div className="actrs-card p-3">
                  <h2 className="h6">Top three in each subject</h2>
                  <div className="table-responsive"><table className="table table-sm mb-0">
                    <thead><tr><th>Subject</th><th>1st</th><th>2nd</th><th>3rd</th></tr></thead>
                    <tbody>{last.subjects.map((s) => {
                      const top = [...last.rows].filter((r) => r.totals[s.id] !== null).sort((a, b) => (b.totals[s.id] as number) - (a.totals[s.id] as number)).slice(0, 3);
                      return <tr key={s.id}><td className="fw-semibold">{s.name}</td>{[0, 1, 2].map((i) => <td key={i} className="small">{top[i] ? `${top[i].name} (${top[i].totals[s.id]})` : "-"}</td>)}</tr>;
                    })}</tbody>
                  </table></div>
                </div></div>
              </div>
            );
          })()}
        </>
      )}
    </div>
  );
}

function round(n: number) { return Math.round(n * 10) / 10; }

function exportRanking(t: TermResult, view: string, className: string, levelId: string | null, b: PBundle) {
  const name = `${className}-${t.term.year}-${t.term.name}-${view === "overall" ? "overall" : t.subjects.find((s) => s.id === view)?.name}`.replace(/[^\w.-]+/g, "_");
  if (view === "overall") {
    downloadCsv(`${name}.csv`, [
      ["Position", "Learner", ...t.subjects.map((s) => s.name), "Total", "Average", "Grade"],
      ...t.rows.map((r) => [r.position ?? "", r.name, ...t.subjects.map((s) => r.totals[s.id] ?? ""), r.count ? r.total : "", r.average === null ? "" : round(r.average), r.grade?.code ?? ""]),
    ]);
  } else {
    downloadCsv(`${name}.csv`, [
      ["Position", "Learner", "SBA", "Exam", "Total", "Grade"],
      ...[...t.rows].sort((a, c) => (a.subjectPos[view] ?? 9999) - (c.subjectPos[view] ?? 9999)).map((r) => [r.subjectPos[view] ?? "", r.name, r.sba[view] ?? "", r.exam[view] ?? "", r.totals[view] ?? "", bandFor(r.totals[view] ?? null, b.bands, levelId)?.code ?? ""]),
    ]);
  }
}
