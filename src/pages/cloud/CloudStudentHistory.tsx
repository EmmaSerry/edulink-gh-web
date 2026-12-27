import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { CloudSchoolService } from "@services/cloud/SchoolService";
import { PlatformPaymentsService } from "@services/cloud/PlatformPaymentsService";
import { rest } from "@/lib/supabaseClient";
import { CloudTemplateSettingsService } from "@services/cloud/TemplateSettingsService";
import type { SchoolRow } from "@/types/database";
import type { TemplateSettings } from "@models/TemplateSettings";
import { AcademicHistoryService, RATING_LABEL, type StudentHistory } from "@services/cloud/AcademicHistoryService";
import { downloadHistoryWorkbook, historyText } from "@/lib/academicHistoryExport";
import { printTranscript } from "@/lib/transcript";

/** One learner's complete academic history, term by term - view, download, print/PDF, share. */
export function CloudStudentHistory() {
  const { id } = useParams<{ id: string }>();
  const [data, setData] = useState<StudentHistory | null>(null);
  const [school, setSchool] = useState<SchoolRow | null>(null);
  const [settings, setSettings] = useState<TemplateSettings | null>(null);
  const schoolName = school?.name ?? "School";
  const [tp, setTp] = useState<{ price: number; credits: number } | null>(null);
  const [districtName, setDistrictName] = useState<string | null>(null);
  const [showBuy, setShowBuy] = useState(false);
  const [buyQty, setBuyQty] = useState("1");
  const [tBusy, setTBusy] = useState(false);
  const [tErr, setTErr] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    AcademicHistoryService.load(id)
      .then((d) => {
        setData(d);
        CloudTemplateSettingsService.get(d.student.school_id).then(setSettings).catch(() => undefined);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Could not load the history."));
    CloudSchoolService.getProfile()
      .then((sc) => {
        setSchool(sc);
        if (sc?.district_id) {
          rest
            .select<{ name: string }>("districts", { filters: { id: `eq.${sc.district_id}` }, limit: 1 })
            .then((r) => setDistrictName(r[0]?.name ?? null))
            .catch(() => undefined);
        }
      })
      .catch(() => undefined);
    PlatformPaymentsService.transcriptPricing().then(setTp).catch(() => setTp({ price: 0, credits: 0 }));
  }, [id]);

  async function share() {
    if (!data) return;
    const text = historyText(data, schoolName);
    try {
      if (navigator.share) {
        await navigator.share({ title: `${data.fullName} - academic history`, text });
        return;
      }
      await navigator.clipboard.writeText(text);
      setNote("Summary copied. Paste it into SMS, WhatsApp or an email.");
    } catch {
      /* the person closed the share sheet */
    }
  }

  async function generateTranscript() {
    if (!data) return;
    setTErr(null);
    const price = tp?.price ?? 0;
    const credits = tp?.credits ?? 0;
    if (price > 0 && credits < 1) {
      setShowBuy(true);
      return;
    }
    const q = price > 0 ? `Generate the official transcript for ${data.fullName}? This uses 1 transcript credit (GHS ${price.toFixed(2)}). You have ${credits} left.` : `Generate the official transcript for ${data.fullName}?`;
    if (!window.confirm(q)) return;
    // open the print window now (inside the click) so the browser does not block it
    const win = window.open("", "_blank", "width=900,height=1100");
    setTBusy(true);
    try {
      const r = await PlatformPaymentsService.useTranscriptCredit(data.student.id);
      setTp((p) => ({ price: p?.price ?? price, credits: r.credits_left }));
      await printTranscript(data, school, settings, { reference: r.reference, districtName, win });
    } catch (e) {
      win?.close();
      const msg = e instanceof Error ? e.message : "Could not generate the transcript.";
      if (/NO_TRANSCRIPT_CREDITS/.test(msg)) setShowBuy(true);
      else setTErr(msg);
    } finally {
      setTBusy(false);
    }
  }

  async function buyCredits() {
    const n = Math.floor(Number(buyQty));
    if (!n || n < 1) {
      setTErr("Enter how many transcripts you want to pay for.");
      return;
    }
    setTBusy(true);
    setTErr(null);
    try {
      await PlatformPaymentsService.checkout({ kind: "transcript_credits", quantity: n });
    } catch (e) {
      setTErr(e instanceof Error ? e.message : "Could not start the payment.");
      setTBusy(false);
    }
  }

  if (error) return <div className="alert alert-danger">{error}</div>;
  if (!data) return <p className="text-muted">Loading…</p>;

  return (
    <div>
      <div className="d-flex flex-wrap justify-content-between align-items-start gap-2 mb-3">
        <div>
          <h1 className="h4 mb-0">{data.fullName}</h1>
          <div className="text-muted">Academic history &middot; {data.student.student_id}</div>
        </div>
        <div className="d-flex flex-wrap gap-2">
          <button className="btn btn-outline-primary btn-sm" onClick={() => downloadHistoryWorkbook(data, schoolName)} disabled={data.terms.length === 0}>
            <i className="bi bi-file-earmark-excel me-1" />Download Excel
          </button>
          <button className="btn btn-outline-primary btn-sm" onClick={() => void generateTranscript()} disabled={data.terms.length === 0 || tBusy}>
            <i className="bi bi-patch-check me-1" />{tBusy ? "Please wait…" : `Official transcript${tp && tp.price > 0 ? ` (GHS ${tp.price.toFixed(2)})` : ""}`}
          </button>
          <button className="btn btn-outline-primary btn-sm" onClick={share} disabled={data.terms.length === 0}>
            <i className="bi bi-share me-1" />Share
          </button>
          <Link to={`/students/${data.student.id}/edit`} className="btn btn-outline-secondary btn-sm">Back to learner</Link>
        </div>
      </div>
      {note && <div className="alert alert-success py-2">{note}</div>}
      {tErr && <div className="alert alert-danger py-2">{tErr}</div>}
      {showBuy && tp && (
        <div className="actrs-card p-3 mb-3">
          <div className="d-flex justify-content-between">
            <h2 className="h6 fw-bold">Pay for official transcripts</h2>
            <button className="btn-close" onClick={() => setShowBuy(false)} aria-label="Close" />
          </div>
          <p className="small text-muted mb-2">
            Each official transcript costs <strong>GHS {tp.price.toFixed(2)}</strong>. You have <strong>{tp.credits}</strong> transcript credit{tp.credits === 1 ? "" : "s"}. Pay by Mobile Money; credits are added as soon as the payment goes through, then come back and press the button again.
          </p>
          <div className="d-flex flex-wrap gap-2 align-items-center">
            <div className="input-group" style={{ maxWidth: 230 }}>
              <input className="form-control" type="number" min={1} value={buyQty} onChange={(e) => setBuyQty(e.target.value)} />
              <span className="input-group-text">transcripts</span>
            </div>
            <button className="btn btn-primary" onClick={() => void buyCredits()} disabled={tBusy}>
              Pay GHS {((Math.floor(Number(buyQty)) || 0) * tp.price).toFixed(2)} with Mobile Money
            </button>
          </div>
        </div>
      )}

      {data.terms.length === 0 && <div className="actrs-card p-4 text-muted">No terms on record for this learner yet.</div>}

      {data.terms.map((t) => (
        <div className="actrs-card p-0 mb-3" key={t.termId}>
          <div className="p-3 border-bottom d-flex flex-wrap justify-content-between gap-2">
            <div>
              <div className="fw-bold">{t.yearLabel} &middot; {t.termName}</div>
              <div className="text-muted small">{t.className}{t.levelName && t.levelName !== t.className ? ` (${t.levelName})` : ""}</div>
            </div>
            <div className="text-end small">
              {t.subjects.length > 0 && <div>Average: <strong>{t.average ?? "-"}</strong>{t.overallGrade && <span className="badge text-bg-primary ms-1">{t.overallGrade}</span>}</div>}
              {t.daysPresent !== null && <div className="text-muted">Days present: {t.daysPresent}</div>}
            </div>
          </div>
          {t.subjects.length === 0 && t.skillAreas.length > 0 ? (
            <div className="p-3">
              <div className="small text-muted mb-2">Kindergarten skills (Gold, Silver, Bronze)</div>
              {t.skillAreas.map((g) => (
                <div className="mb-3" key={g.area}>
                  <div className="fw-semibold mb-1">{g.area}</div>
                  <table className="table table-sm align-middle mb-0">
                    <tbody>
                      {g.skills.map((s) => (
                        <tr key={s.description}>
                          <td>{s.description}</td>
                          <td className="text-end text-nowrap"><span className={`badge ${s.rating === "G" ? "text-bg-warning" : s.rating === "S" ? "text-bg-secondary" : s.rating === "B" ? "text-bg-danger" : "text-bg-light border"}`}>{RATING_LABEL[s.rating] ?? s.rating}</span></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))}
            </div>
          ) : t.subjects.length === 0 ? (
            <p className="text-muted small p-3 mb-0">No scores or skill ratings recorded for this term.</p>
          ) : (
            <div className="table-responsive">
              <table className="table table-sm align-middle mb-0">
                <thead>
                  <tr><th>Subject</th><th className="text-center">SBA</th><th className="text-center">Exam</th><th className="text-center">Total</th><th className="text-center">Grade</th></tr>
                </thead>
                <tbody>
                  {t.subjects.map((s) => (
                    <tr key={s.name}>
                      <td>{s.name}</td>
                      <td className="text-center">{s.sba ?? "-"}</td>
                      <td className="text-center">{s.exam ?? "-"}</td>
                      <td className="text-center fw-semibold">{s.total ?? "-"}</td>
                      <td className="text-center">{s.grade}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {t.remarks.length > 0 && (
            <div className="p-3 border-top small">
              {t.remarks.map((r) => (
                <div key={r.label}><strong>{r.label}:</strong> {r.text}</div>
              ))}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
