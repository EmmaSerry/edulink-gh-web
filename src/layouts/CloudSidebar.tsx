import { useEffect, useState } from "react";
import { NavLink } from "react-router-dom";
import { useCloudAuth } from "@contexts/CloudAuthContext";
import { CloudSchoolService } from "@services/cloud/SchoolService";
import { BrandMark } from "@components/BrandMark";
import { rest } from "@/lib/supabaseClient";
import type { UserRole } from "@/types/database";

const SCHOOL_ADMIN_ROLES: UserRole[] = ["school_admin", "district_admin", "platform_admin"];
const DISTRICT_ADMIN_ROLES: UserRole[] = ["district_admin", "platform_admin"];
// Finances are reserved: district administrators have no access.
const FEE_MANAGER_ROLES: UserRole[] = ["bursar", "school_admin", "platform_admin"];
// Narrower than DISTRICT_ADMIN_ROLES - see RequireAdmin.tsx.
const PLATFORM_ADMIN_ROLES: UserRole[] = ["platform_admin"];
const SUBSCRIPTION_SUBMIT_ROLES: UserRole[] = ["school_admin", "bursar"];
// Same four roles as FEE_MANAGER_ROLES today, kept as its own constant
// for the same reason RequireAdmin.tsx does - see that file's comment.
const REPORT_SAMPLE_ROLES: UserRole[] = ["bursar", "school_admin", "district_admin", "platform_admin"];

const MOCK_ROLES: UserRole[] = ["school_admin", "teacher", "district_admin", "platform_admin"];

interface NavItem {
  path: string;
  label: string;
  icon: string;
  /** Hidden from the 'teacher' role - see edulink_gh_phase0l_role_access.sql. */
  adminOnly?: boolean;
  /** Hidden from everyone except district_admin/platform_admin - see
   *  edulink_gh_phase0n_district_dashboard.sql. A school_admin doesn't
   *  see this even though they otherwise see every admin-only item. */
  districtOnly?: boolean;
  /** Hidden from everyone except bursar/school_admin/district_admin/
   *  platform_admin, and further hidden from a school_admin/bursar
   *  whose own school isn't private - see edulink_gh_phase1a_fees.sql.
   *  Public schools don't collect fees through this screen. */
  feesOnly?: boolean;
  /** Only platform_admin - the Super Admin Dashboard, see
   *  edulink_gh_phase1d_subscriptions.sql. Deliberately not shown to
   *  district_admin, unlike every other *Only flag here. */
  platformOnly?: boolean;
  /** school_admin and bursar only (report-card fees). */
  reportFeesOnly?: boolean;
  /** teacher and school_admin (WhatsApp to parents). */
  whatsappOnly?: boolean;
  /** Only school_admin/bursar - reporting your OWN school's
   *  subscription payment. district_admin/platform_admin have no
   *  single school for this to mean anything. */
  subscriptionOnly?: boolean;
  /** Only bursar/school_admin/district_admin/platform_admin - the
   *  Sample report preview screen. Not shown to teacher, who already
   *  has real students/reports to check via Reports. */
  reportSampleOnly?: boolean;
  /** Mock Exams: school_admin, teacher, district_admin, platform_admin. */
  mockOnly?: boolean;
  /** Mock Exams district view: district_admin, platform_admin. */
  mockDistrictOnly?: boolean;
  /** Daily attendance register: teacher and school_admin. */
  attendanceOnly?: boolean;
  /** Attendance reports: teacher, school_admin, district_admin, platform_admin. */
  attendanceReportsOnly?: boolean;
  /** District school census: only shown to a district/platform admin who
   *  actually has census data loaded (the database decides). */
  censusOnly?: boolean;
}

const NAV_ITEMS: NavItem[] = [
  { path: "/dashboard", label: "Dashboard", icon: "bi-speedometer2" },
  { path: "/district", label: "District overview", icon: "bi-diagram-3", districtOnly: true },
  { path: "/district-census", label: "School census", icon: "bi-clipboard-data", censusOnly: true },
  { path: "/accounts", label: "Accounts", icon: "bi-people-fill", districtOnly: true },
  { path: "/students", label: "Students", icon: "bi-people" },
  { path: "/duplicates", label: "Duplicate learners", icon: "bi-files", adminOnly: true },
  { path: "/statistics", label: "Statistics", icon: "bi-bar-chart-line" },
  { path: "/staff", label: "Staff", icon: "bi-person-badge", adminOnly: true },
  { path: "/credentials", label: "Login credentials", icon: "bi-key", adminOnly: true },
  { path: "/send-details", label: "Send login details", icon: "bi-send", adminOnly: true },
  { path: "/attendance", label: "Daily attendance", icon: "bi-calendar-check", attendanceOnly: true },
  { path: "/attendance/reports", label: "Attendance reports", icon: "bi-graph-up", attendanceReportsOnly: true },
  { path: "/assessments", label: "Assessment entry", icon: "bi-clipboard-check" },
  { path: "/report-remarks", label: "Remarks & attendance", icon: "bi-journal-text" },
  { path: "/reports", label: "Reports", icon: "bi-file-earmark-text" },
  { path: "/reports/sample", label: "Sample report", icon: "bi-file-earmark-ruled", reportSampleOnly: true },
  { path: "/mock-exams", label: "Mock Exams", icon: "bi-mortarboard-fill", mockOnly: true },
  { path: "/mock-exams/district", label: "Mock Exams: district", icon: "bi-graph-up-arrow", mockDistrictOnly: true },
  { path: "/sms", label: "SMS to parents", icon: "bi-chat-dots" },
  { path: "/fees", label: "Fees", icon: "bi-cash-coin", feesOnly: true },
  { path: "/report-fees", label: "Report fees", icon: "bi-receipt", reportFeesOnly: true },
  { path: "/credits", label: "SMS & WhatsApp credits", icon: "bi-wallet2", reportFeesOnly: true },
  { path: "/whatsapp", label: "WhatsApp to parents", icon: "bi-whatsapp", whatsappOnly: true },
  { path: "/subscription", label: "Subscription", icon: "bi-credit-card", subscriptionOnly: true },
  { path: "/billing", label: "Super Admin", icon: "bi-shield-lock", platformOnly: true },
  { path: "/inactive-schools", label: "Inactive schools", icon: "bi-building-x", platformOnly: true },
  { path: "/export-data", label: "Export all data", icon: "bi-cloud-download", platformOnly: true },
  { path: "/census-fees", label: "Census dashboard", icon: "bi-clipboard-data", platformOnly: true },
  { path: "/sports-fees", label: "Sports fee accounts", icon: "bi-trophy", platformOnly: true },
  { path: "/report-payments", label: "Report payments", icon: "bi-cash-stack", platformOnly: true },
  { path: "/messaging-admin", label: "Messaging & payments", icon: "bi-megaphone", platformOnly: true },
  { path: "/district-admins", label: "District admins", icon: "bi-person-gear", platformOnly: true },
  { path: "/independent-schools", label: "Independent schools", icon: "bi-buildings", platformOnly: true },
  { path: "/photo-sales", label: "Photo editor", icon: "bi-camera", platformOnly: true },
  { path: "/training", label: "Training environment", icon: "bi-mortarboard", platformOnly: true },
  { path: "/audit-log", label: "Audit log", icon: "bi-clock-history", adminOnly: true },
  { path: "/settings", label: "Settings", icon: "bi-gear", adminOnly: true },
];

export function CloudSidebar() {
  const { profile } = useCloudAuth();
  const isSchoolAdmin = !!profile && SCHOOL_ADMIN_ROLES.includes(profile.role);
  const isDistrictAdmin = !!profile && DISTRICT_ADMIN_ROLES.includes(profile.role);
  const isFeeManager = !!profile && FEE_MANAGER_ROLES.includes(profile.role);
  const isReportSampleRole = !!profile && REPORT_SAMPLE_ROLES.includes(profile.role);

  // Only a school_admin/bursar's own school needs checking - a
  // district_admin/platform_admin has no single school in the sidebar
  // context, so they see "Fees" like every other admin-only item and
  // the page itself handles the rest.
  const [schoolIsPrivate, setSchoolIsPrivate] = useState<boolean | null>(null);
  useEffect(() => {
    if (!profile?.school_id || !["school_admin", "bursar"].includes(profile.role)) {
      setSchoolIsPrivate(null);
      return;
    }
    CloudSchoolService.getProfile()
      .then((s) => setSchoolIsPrivate(s?.is_private ?? false))
      .catch(() => setSchoolIsPrivate(false));
  }, [profile?.school_id, profile?.role]);

  // The census link only appears when the database lets this person read
  // census rows (the Super Admin, and the district admin of the district
  // the census belongs to).
  const [hasCensus, setHasCensus] = useState(false);
  useEffect(() => {
    if (!profile || !DISTRICT_ADMIN_ROLES.includes(profile.role)) {
      setHasCensus(false);
      return;
    }
    rest
      .select<{ id: string }>("district_census_schools", { select: "id", limit: 1 })
      .then((rows) => setHasCensus(rows.length > 0))
      .catch(() => setHasCensus(false));
  }, [profile?.role]);

  const isPlatformAdmin = !!profile && PLATFORM_ADMIN_ROLES.includes(profile.role);
  const isSubscriptionSubmitter = !!profile && SUBSCRIPTION_SUBMIT_ROLES.includes(profile.role);

  const items = NAV_ITEMS.filter((item) => {
    if (item.censusOnly) return isDistrictAdmin && hasCensus;
    if (item.attendanceReportsOnly)
      return !!profile && ["teacher", "school_admin", "district_admin", "platform_admin"].includes(profile.role);
    if (item.attendanceOnly) return !!profile && ["school_admin", "teacher"].includes(profile.role);
    if (item.mockOnly) return !!profile && MOCK_ROLES.includes(profile.role);
    if (item.mockDistrictOnly) return isDistrictAdmin;
    if (item.districtOnly) return isDistrictAdmin;
    if (item.platformOnly) return isPlatformAdmin;
    // Locked for everyone except the Super Admin until WhatsApp is fully set up.
    if (item.whatsappOnly) return profile?.role === "platform_admin";
    if (item.reportFeesOnly) return !!profile && ["school_admin", "bursar"].includes(profile.role);
    if (item.subscriptionOnly) return isSubscriptionSubmitter;
    if (item.reportSampleOnly) return isReportSampleRole;
    if (item.feesOnly) {
      if (!isFeeManager) return false;
      if (["school_admin", "bursar"].includes(profile?.role ?? "")) return schoolIsPrivate !== false;
      return true;
    }
    if (item.adminOnly) return isSchoolAdmin;
    return true;
  });

  return (
    <aside className="actrs-sidebar d-flex flex-column p-3" style={{ width: 260 }}>
      <div className="mb-4 px-1 d-flex align-items-center gap-2">
        <BrandMark />
        <div className="lh-sm">
          <div className="fw-bold">EduLink GH</div>
          <div className="text-muted" style={{ fontSize: "0.7rem" }}>
            {profile?.role === "platform_admin"
              ? "Platform dashboard"
              : profile?.role === "district_admin"
                ? "District dashboard"
                : "School dashboard"}
          </div>
        </div>
      </div>
      <nav className="flex-grow-1">
        <ul className="nav nav-pills flex-column">
          {items.map((item) => (
            <li className="nav-item" key={item.path}>
              <NavLink
                to={item.path}
                end
                className={({ isActive }) => `nav-link d-flex align-items-center gap-2 ${isActive ? "active" : ""}`}
              >
                <i className={`bi ${item.icon}`} />
                <span>{item.label}</span>
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
      <div className="text-white-50 small px-1">EduLink GH &middot; Phase 1</div>
    </aside>
  );
}
