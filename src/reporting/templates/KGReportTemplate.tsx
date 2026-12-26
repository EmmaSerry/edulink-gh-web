import type { ReportSnapshot, ReportSnapshotLearningArea, ReportSnapshotSkillRating } from "../ReportSnapshot.types";
import type { TemplateSettings } from "@models/TemplateSettings";
import { ReportPage } from "../ReportPage";
import { ReportFeesSection } from "../ReportFeesSection";
import { SignatureBlock } from "../SignatureBlock";
import { VerifyQr } from "../VerifyQr";
import { KgLegend } from "../KgLegend";
import { formatDateForDisplay } from "@utils/dateUtils";
import "@styles/kg-cover.css";

/**
 * KG (Kindergarten) report - Module 15b redesign, revised to a fixed
 * 3-page layout matching the sample the school sent (KG REPORT
 * FORMAT.pdf) - the first version of this redesign used 9 pages (one
 * per section) and printing that many pages per learner was judged too
 * costly. Same content as before, just grouped onto three pages
 * instead of spread across nine - nothing about WHAT is shown changed,
 * only how it's paginated:
 *
 *   1. Cover + Learner Information - district logo (replaces the old
 *      NaCCA logo entirely), a slot for the school's own logo, a slot
 *      for the learner's photo with their name printed boldly beneath
 *      it, the District/School/Learner identification, AND (new in
 *      this revision, combined onto the same page) the bio-data/
 *      attendance grid plus the official G/S/B/X/O legend. Deliberately
 *      carries no NaCCA/copyright notice of any kind.
 *   2. The first three learning areas (Language and Literacy, Numeracy,
 *      Creative Arts).
 *   3. The remaining learning areas (Our World and Our People, Socio-
 *      Emotional Learning), General Comments, and School Information
 *      (vacation/reopening dates, progression, private-school fees,
 *      signatures).
 *
 * The 3-way area split (first three vs. the rest) assumes the seeded
 * five-area order (edulink_gh_phase1c_kg_report_redesign.sql) - if a
 * school ever has a different number of learning areas this still
 * degrades reasonably (page 2 gets up to three, page 3 gets whatever's
 * left plus the fixed sections below it) rather than breaking.
 *
 * Each `ReportPage` below is one physical page in the export/print
 * pipeline (see PdfService.ts, which rasterizes one `.actrs-report-
 * page` node per PDF page and scales it to fill that page - a page
 * with a bit more content than usual just renders slightly smaller,
 * nothing is ever cropped). Only the very last one passes through the
 * batch's real `isLastPage` so report-print.css's page-break-after
 * rule only stops between different students' reports, never partway
 * through one student's own 3 pages.
 */

const AREA_ACCENTS = ["teal", "plum", "rose", "green", "amber"] as const;

function initialsOf(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  return parts
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
}

/** The school's own report header text, shown above everything on every KG page (same text the
 *  Primary/JHS cards print above their title). */
function TopLine({ school }: { school: ReportSnapshot["school"] }) {
  return school.reportHeader ? <div className="actrs-report-topline">{school.reportHeader}</div> : null;
}

/** The school's report footer text, printed at the bottom of every KG page. */
function PageFooter({ school }: { school: ReportSnapshot["school"] }) {
  return school.reportFooter ? <div className="actrs-report-footer">{school.reportFooter}</div> : null;
}

/** School contact details for the KG front page: location, Ghana Post GPS digital address, postal address,
 *  telephone, email and website - the same details the Primary/JHS letterhead carries, plus GPS. */
function SchoolContact({ school }: { school: ReportSnapshot["school"] }) {
  const line1 = [
    school.physicalAddress ? `Location: ${school.physicalAddress}` : "",
    school.digitalAddress ? `GPS: ${school.digitalAddress}` : "",
  ].filter(Boolean);
  const line2 = [
    school.postalAddress ? `Postal: ${school.postalAddress}` : "",
    school.telephone ? `Tel: ${school.telephone}` : "",
    school.email ? `Email: ${school.email}` : "",
    school.website ? school.website : "",
  ].filter(Boolean);
  if (line1.length === 0 && line2.length === 0) return null;
  return (
    <div className="kg-cover-contact">
      {line1.length > 0 && <div>{line1.join("  |  ")}</div>}
      {line2.length > 0 && <div>{line2.join("  |  ")}</div>}
    </div>
  );
}

function IdentLine({ snapshot }: { snapshot: ReportSnapshot }) {
  const { student, term } = snapshot;
  return (
    <div className="actrs-report-summary-line" style={{ marginTop: -2 }}>
      {student.fullName} &middot; {student.className} &middot; {term.termName}, {term.academicYearLabel}
    </div>
  );
}

/** One skill's row in the G/S/B checkmark table - item 11 of the
 *  original redesign: the selected proficiency level gets a bold check
 *  mark under its own column, nothing under the other two. X (not
 *  assessed) and O (absent) aren't proficiency levels, so instead of
 *  three empty columns they get one merged status note. */
function SkillRow({ skill }: { skill: ReportSnapshotSkillRating }) {
  const rating = skill.rating;
  if (rating === "X" || rating === "O") {
    return (
      <tr>
        <td>{skill.serialNumber || ""}</td>
        <td className="col-skill">{skill.description}</td>
        <td colSpan={3} className="col-status">
          {rating === "X" ? "Not assessed" : "Absent"}
        </td>
        <td className="col-comment">{skill.comment || ""}</td>
      </tr>
    );
  }
  return (
    <tr>
      <td>{skill.serialNumber || ""}</td>
      <td className="col-skill">{skill.description}</td>
      <td className={`col-rating gold${rating === "G" ? " active" : ""}`}>
        {rating === "G" && <span className="check">&#10003;</span>}
      </td>
      <td className={`col-rating silver${rating === "S" ? " active" : ""}`}>
        {rating === "S" && <span className="check">&#10003;</span>}
      </td>
      <td className={`col-rating bronze${rating === "B" ? " active" : ""}`}>
        {rating === "B" && <span className="check">&#10003;</span>}
      </td>
      <td className="col-comment">{skill.comment || ""}</td>
    </tr>
  );
}

function LearningAreaBlock({
  area,
  accent,
}: {
  area: ReportSnapshotLearningArea;
  accent: (typeof AREA_ACCENTS)[number];
}) {
  return (
    <div className="mb-3">
      <div className={`actrs-report-remarks accent-${accent} mb-2`}>
        <span className="remark-label">{area.name}</span>
      </div>
      {area.skills.length === 0 ? (
        <p className="text-muted small">No skills are set to appear for this learning area this term.</p>
      ) : (
        <table className="actrs-report-table kg-skill-table">
          <thead>
            <tr>
              <th style={{ width: 30 }}>S/N</th>
              <th className="col-skill">Skill</th>
              <th className="col-rating">Gold</th>
              <th className="col-rating">Silver</th>
              <th className="col-rating">Bronze</th>
              <th className="col-comment">Comments</th>
            </tr>
          </thead>
          <tbody>
            {area.skills.map((skill) => (
              <SkillRow key={skill.skillId} skill={skill} />
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

export function KGReportTemplate({ snapshot, settings, isLastPage }: {
  snapshot: ReportSnapshot; settings: TemplateSettings; isLastPage?: boolean;
}) {
  const { school, student, term, attendance, learningAreas, kgRemarks, feeSummary } = snapshot;
  const areas = learningAreas ?? [];
  const firstAreas = areas.slice(0, 3);
  const restAreas = areas.slice(3);

  return (
    <>
      {/* ---------------- Page 1: Cover + Learner Information ---------------- */}
      <ReportPage settings={settings} school={school} isLastPage={false}>
        <TopLine school={school} />
        {/* Letterhead banner in the school's two colours: district logo (logo only - no district
            name) on the left, the SCHOOL NAME in the middle, the school's own logo on the right. */}
        <div className="kg-cover-letterhead">
          <div className="kg-cover-district">
            {school.districtLogoDataUrl && (
              <span className="district-plate">
                <img src={school.districtLogoDataUrl} alt="" className="district-logo" />
              </span>
            )}
          </div>
          <div className="kg-cover-school-name">
            <div className="name">{school.name || "School"}</div>
            {school.motto && <div className="motto">{school.motto}</div>}
          </div>
          <div className="kg-cover-school-logo-box">
            {school.logoDataUrl ? (
              <img src={school.logoDataUrl} alt="" />
            ) : (
              <span className="placeholder">School Logo</span>
            )}
          </div>
        </div>

        <SchoolContact school={school} />

        <div className="kg-cover-titles">
          <div className="form-title">Kindergarten Learner's Report</div>
          <div className="form-subtitle">
            {student.levelName} &middot; {term.termName}, {term.academicYearLabel}
          </div>
        </div>

        <div className="kg-cover-photo-centered">
          <div className="kg-cover-learner-photo">
            <div className="inner">
              {student.photoDataUrl ? (
                <img src={student.photoDataUrl} alt="" />
              ) : (
                <span className="placeholder">{initialsOf(student.fullName)}</span>
              )}
            </div>
          </div>
        </div>

        <div className="kg-cover-learner-name">{student.fullName}</div>
        <div className="kg-cover-rule" />

        <div className="actrs-report-info-grid">
          <div>
            <span className="label">Learner's Name:</span> {student.fullName}
          </div>
          <div>
            <span className="label">Admission No.:</span> {student.admissionNumber || "-"}
          </div>
          <div>
            <span className="label">Class:</span> {student.className}
          </div>
          <div>
            <span className="label">Sex:</span> {student.gender}
          </div>
          <div>
            <span className="label">Age:</span> {student.ageAtGeneration}
          </div>
          <div>
            <span className="label">Total School Days:</span> {attendance.totalSchoolDays || "-"}
          </div>
          <div>
            <span className="label">Days Present:</span> {attendance.daysPresent ?? "-"}
          </div>
          <div>
            <span className="label">Days Absent:</span> {attendance.daysAbsent ?? "-"}
          </div>
          <div>
            <span className="label">Parent/Guardian:</span> {student.guardianName || "-"}
          </div>
          <div>
            <span className="label">Contact:</span> {student.guardianPhone || "-"}
          </div>
        </div>

        <div className="mt-2">
          <KgLegend />
        </div>
        <div className="kg-cover-bottom-band" />
        <PageFooter school={school} />
      </ReportPage>

      {/* ---------------- Page 2: first three learning areas ---------------- */}
      <ReportPage settings={settings} school={school} isLastPage={false}>
        <TopLine school={school} />
        <IdentLine snapshot={snapshot} />
        {firstAreas.map((area, i) => (
          <LearningAreaBlock key={area.learningAreaId} area={area} accent={AREA_ACCENTS[i % AREA_ACCENTS.length]} />
        ))}
        <PageFooter school={school} />
      </ReportPage>

      {/* ---------------- Page 3: remaining learning areas + comments + school info ---------------- */}
      <ReportPage settings={settings} school={school} isLastPage={isLastPage}>
        <TopLine school={school} />
        <IdentLine snapshot={snapshot} />
        {restAreas.map((area, i) => (
          <LearningAreaBlock
            key={area.learningAreaId}
            area={area}
            accent={AREA_ACCENTS[(i + firstAreas.length) % AREA_ACCENTS.length]}
          />
        ))}

        <div className="actrs-report-remarks accent-plum mb-2">
          <span className="remark-label">General Comments</span>
        </div>
        <div className="kg-comments-box mb-3">{kgRemarks?.generalComment || "-"}</div>

        <div className="actrs-report-remarks accent-amber mb-3">
          <span className="remark-label">School Information</span>
        </div>
        <div className="actrs-report-info-grid" style={{ marginBottom: 16 }}>
          <div>
            <span className="label">Vacation Date:</span> {formatDateForDisplay(term.vacationDate)}
          </div>
          <div>
            <span className="label">Reopening Date:</span> {formatDateForDisplay(term.reopeningDate)}
          </div>
          {kgRemarks?.progression && (
            <div>
              <span className="label">Progression:</span> {kgRemarks.progression}
            </div>
          )}
        </div>
        <ReportFeesSection feeSummary={feeSummary} />
        <SignatureBlock
          settings={settings}
          classTeacherName={kgRemarks?.classTeacherName}
          classTeacherSignatureDataUrl={kgRemarks?.classTeacherSignatureDataUrl}
          headTeacherName={kgRemarks?.headTeacherName}
        />
        <VerifyQr verification={snapshot.verification} />
        <PageFooter school={school} />
      </ReportPage>
    </>
  );
}
