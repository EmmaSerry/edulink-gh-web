import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { CloudSchoolService } from "@services/cloud/SchoolService";
import { AcademicHistoryService, RATING_LABEL, type StudentHistory } from "@services/cloud/AcademicHistoryService";
import { downloadHistoryWorkbook, historyText, printHistory } from "@/lib/academicHistoryExport";

/** One learner's complete academic history, term by term - view, download, print/PDF, share. */
export function CloudStudentHistory() {
  const { id } = useParams<{ id: string }>();
  const [data, setData] = useState<StudentHistory | null>(null);
  const [schoolName, setSchoolName] = useState("School");
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    AcademicHistoryService.load(id)
      .then(setData)
      .catch((e) => setError(e instanceof Error ? e.message : "Could not load the history."));
    CloudSchoolService.getProfile()
      .then((s) => s && setSchoolName(s.name))
      .catch(() => undefined);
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
          <button className="btn btn-outline-primary btn-sm" onClick={() => printHistory(data, schoolName)} disabled={data.terms.length === 0}>
            <i className="bi bi-printer me-1" />Print / Save as PDF
          </button>
          <button className="btn btn-outline-primary btn-sm" onClick={share} disabled={data.terms.length === 0}>
            <i className="bi bi-share me-1" />Share
          </button>
          <Link to={`/students/${data.student.id}/edit`} className="btn btn-outline-secondary btn-sm">Back to learner</Link>
        </div>
      </div>
      {note && <div className="alert alert-success py-2">{note}</div>}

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
