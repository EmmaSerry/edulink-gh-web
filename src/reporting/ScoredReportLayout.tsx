import type { CSSProperties } from "react";
import type { ReportSnapshot } from "./ReportSnapshot.types";
import type { TemplateSettings } from "@models/TemplateSettings";
import { ReportPage } from "./ReportPage";
import { ReportHeader } from "./ReportHeader";
import { ReportFeesSection } from "./ReportFeesSection";
import { SignatureBlock } from "./SignatureBlock";
import { VerifyQr } from "./VerifyQr";
import { formatDateForDisplay } from "@utils/dateUtils";
import { mixHex, safeHex, shade, tileFor } from "./colorContrast";

/**
 * Shared layout for every "scored" report (Lower Primary, Upper Primary,
 * JHS). Each level's template component is a thin wrapper that renders THIS
 * layout with a level-specific title; the subject list is entirely
 * data-driven, and every subject row reads its own values from its own
 * `snapshot.subjects[i]` (so one subject can never show another's position).
 *
 * The "performance at a glance" tiles are filled with the school's own
 * colours, and their text colour is chosen automatically for contrast.
 */

/** Performance band for a 0-100 total - drives the bar and grade chip colour. */
function bandOf(total: number | null): "a" | "b" | "c" | "d" | "e" | "none" {
  if (total === null || total === undefined) return "none";
  if (total >= 80) return "a";
  if (total >= 65) return "b";
  if (total >= 50) return "c";
  if (total >= 40) return "d";
  return "e";
}

/** Bar colours per performance band (kept here, not in CSS, so no other stylesheet can wash them out). */
const BAND_COLOUR: Record<string, string> = {
  a: "#2f9e5b",
  b: "#1f9aa8",
  c: "#d9a21b",
  d: "#e07a2b",
  e: "#c8424f",
  none: "#9aa4b2",
};

/**
 * The little score bar next to each Total. It is ONE element painted with a hard-stop gradient
 * (coloured part = the score, grey part = the rest), with fixed pixel size. It has no child
 * elements and no percentage heights, so it draws the same on screen, in print and in the PDF.
 */
function scoreBarStyle(total: number, band: string): CSSProperties {
  const pct = Number.isFinite(total) ? Math.max(0, Math.min(100, total)) : 0;
  const colour = BAND_COLOUR[band] ?? BAND_COLOUR.none;
  return {
    display: "inline-block",
    verticalAlign: "middle",
    width: 46,
    height: 6,
    borderRadius: 3,
    backgroundColor: "#e3e8ef",
    backgroundImage: `linear-gradient(to right, ${colour} 0%, ${colour} ${pct}%, #e3e8ef ${pct}%, #e3e8ef 100%)`,
    overflow: "hidden",
  };
}

export function ScoredReportLayout({
  snapshot,
  settings,
  title,
  isLastPage,
}: {
  snapshot: ReportSnapshot;
  settings: TemplateSettings;
  title: string;
  isLastPage?: boolean;
}) {
  const { school, student, term, attendance, subjects, overall, scoredRemarks, feeSummary } = snapshot;

  // Tile fills come from the school's two colours; text colour is automatic.
  const primary = safeHex(settings.primaryColorHex, "#1f3864");
  const secondary = safeHex(settings.secondaryColorHex, "#2f6fb0");
  const tiles = [
    tileFor(primary),
    tileFor(secondary),
    tileFor(mixHex(primary, secondary, 0.5)),
    tileFor(shade(primary, -0.1)),
  ];
  const tileStyle = (i: number): CSSProperties => ({
    color: tiles[i].text,
    backgroundColor: tiles[i].from,
    backgroundImage: `linear-gradient(135deg, ${tiles[i].from} 0%, ${tiles[i].to} 100%)`,
    borderColor: tiles[i].to,
  });

  return (
    <ReportPage settings={settings} school={school} isLastPage={isLastPage}>
      <ReportHeader school={school} term={term} title={title} />

      <div className="actrs-report-student-block">
        <div className="actrs-report-info-grid">
          <div><span className="label">Student's Name</span><span className="value">{student.fullName}</span></div>
          <div><span className="label">Student ID</span><span className="value">{student.studentId}</span></div>
          <div><span className="label">Class</span><span className="value">{student.className}</span></div>
          <div><span className="label">Gender</span><span className="value">{student.gender === "M" ? "Male" : "Female"}</span></div>
          <div><span className="label">Date of Birth</span><span className="value">{formatDateForDisplay(student.dateOfBirth)}</span></div>
          <div><span className="label">Age</span><span className="value">{student.ageAtGeneration}</span></div>
          <div>
            <span className="label">Attendance</span>
            <span className="value">
              {attendance.daysPresent !== null
                ? `${attendance.daysPresent} / ${attendance.totalSchoolDays} days`
                : "Not recorded"}
            </span>
          </div>
          <div><span className="label">Class Size</span><span className="value">{overall?.classSize ?? "-"}</span></div>
        </div>
        <div className="actrs-report-photo">
          {student.photoDataUrl ? (
            <img src={student.photoDataUrl} alt="" />
          ) : (
            <span className="placeholder">{student.fullName.charAt(0).toUpperCase()}</span>
          )}
        </div>
      </div>

      {overall && (
        <div className="actrs-report-stats">
          <div className="stat tile" style={tileStyle(0)}>
            <div className="stat-value">{overall.average.toFixed(1)}</div>
            <div className="stat-label">Average score</div>
          </div>
          <div className="stat tile" style={tileStyle(1)}>
            <div className="stat-value">{overall.gradeCode ?? "-"}</div>
            <div className="stat-label">{overall.gradeLabel ?? "Overall grade"}</div>
          </div>
          <div className="stat tile" style={tileStyle(2)}>
            <div className="stat-value">{overall.positionText ?? "-"}</div>
            <div className="stat-label">Position (of {overall.classSize})</div>
          </div>
          {attendance.attendancePercentage !== null && (
            <div className="stat tile stat-attend" style={tileStyle(3)}>
              <div className="stat-value">{Math.round(Math.max(0, Math.min(100, attendance.attendancePercentage)))}%</div>
              <div className="attend-track" style={{ backgroundColor: mixHex(tiles[3].from, tiles[3].text, 0.3) }}>
                <div
                  className="attend-fill"
                  style={{
                    width: `${Math.max(0, Math.min(100, attendance.attendancePercentage))}%`,
                    backgroundColor: tiles[3].text,
                  }}
                />
              </div>
              <div className="stat-label">Attendance</div>
            </div>
          )}
        </div>
      )}

      <table className="actrs-report-table">
        <thead>
          <tr>
            <th style={{ textAlign: "left" }}>Subject</th>
            <th>SBA (50)</th>
            <th>Exam (50)</th>
            <th className="col-total">Total (100)</th>
            <th>Grade</th>
            <th>Position</th>
          </tr>
        </thead>
        <tbody>
          {(subjects ?? []).map((subject) => {
            const band = bandOf(subject.total);
            return (
              <tr key={subject.subjectId}>
                <td className="subject-name">{subject.subjectName}</td>
                <td>{subject.sba ?? "-"}</td>
                <td>{subject.exam ?? "-"}</td>
                <td className="total-cell">
                  <span className="total-num">{subject.total ?? "-"}</span>
                  {subject.total !== null && subject.total !== undefined && (
                    <span className="bar" style={scoreBarStyle(Number(subject.total), band)} />
                  )}
                </td>
                <td>
                  {subject.gradeCode ? <span className={`grade-chip band-${band}`}>{subject.gradeCode}</span> : "-"}
                </td>
                <td>{subject.positionText ?? "-"}</td>
              </tr>
            );
          })}
          {overall && (
            <tr className="overall-row">
              <td className="subject-name">Overall</td>
              <td colSpan={2}></td>
              <td>{overall.total}</td>
              <td>{overall.gradeCode ?? "-"}</td>
              <td>{overall.positionText ?? "-"}</td>
            </tr>
          )}
        </tbody>
      </table>

      <div className="actrs-report-remarks accent-teal">
        <span className="remark-label">Conduct</span>
        {scoredRemarks?.conductRemark || "-"}
      </div>
      <div className="actrs-report-remarks accent-plum">
        <span className="remark-label">Interest</span>
        {scoredRemarks?.interestRemark || "-"}
      </div>
      <div className="actrs-report-remarks accent-rose">
        <span className="remark-label">Attitude</span>
        {scoredRemarks?.attitudeRemark || "-"}
      </div>
      <div className="actrs-report-remarks">
        <span className="remark-label">Class Teacher's Remark</span>
        {scoredRemarks?.classTeacherRemark || "-"}
      </div>
      <div className="actrs-report-remarks accent-amber">
        <span className="remark-label">Headteacher's Remark</span>
        {scoredRemarks?.headteacherRemark || "-"}
      </div>
      <div className="actrs-report-remarks accent-green promo">
        <span className="remark-label">Promoted To</span>
        {scoredRemarks?.promotion || "-"}
      </div>

      <div className="actrs-report-dates">
        <div className="date-chip"><span className="label">Vacation Date</span> {formatDateForDisplay(term.vacationDate)}</div>
        <div className="date-chip"><span className="label">Reopening Date</span> {formatDateForDisplay(term.reopeningDate)}</div>
      </div>

      <ReportFeesSection feeSummary={feeSummary} />

      <SignatureBlock
        settings={settings}
        classTeacherName={scoredRemarks?.classTeacherName}
        classTeacherSignatureDataUrl={scoredRemarks?.classTeacherSignatureDataUrl}
        headTeacherName={scoredRemarks?.headTeacherName}
      />

      <VerifyQr verification={snapshot.verification} />

      {school.reportFooter && <div className="actrs-report-footer">{school.reportFooter}</div>}
    </ReportPage>
  );
}
