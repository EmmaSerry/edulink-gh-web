import { useEffect, useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { useCloudAuth } from "@contexts/CloudAuthContext";
import { CloudSchoolService } from "@services/cloud/SchoolService";
import { BrandMark } from "@components/BrandMark";
import { rest } from "@/lib/supabaseClient";
import type { UserRole } from "@/types/database";
import "@styles/sidebar-groups.css";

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
  /** Which collapsible menu group this item lives in (see GROUPS below). Items without one stand alone at the top. */
  group?: GroupKey;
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
  emisOnly?: boolean;
  performanceOnly?: boolean;
}

type GroupKey = "assess" | "comms" | "district" | "finance" | "people" | "reports" | "super" | "system";

/** The collapsible menu groups. Groups, and the items inside each, are listed alphabetically on screen. */
const GROUPS: { key: GroupKey; label: string; icon: string }[] = [
  { key: "assess", label: "Assessment & attendance", icon: "bi-clipboard-check" },
  { key: "comms", label: "Communication", icon: "bi-chat-dots" },
  { key: "district", label: "District", icon: "bi-diagram-3" },
  { key: "finance", label: "Finance", icon: "bi-cash-coin" },
  { key: "people", label: "Learners & staff", icon: "bi-people" },
  { key: "reports", label: "Reports & statistics", icon: "bi-file-earmark-text" },
  { key: "super", label: "Super Admin", icon: "bi-shield-lock" },
  { key: "system", label: "System", icon: "bi-gear" },
];

const NAV_ITEMS: NavItem[] = [
  // stands alone at the top
  { path: "/dashboard", label: "Dashboard", icon: "bi-speedometer2" },

  // Assessment & attendance
  { group: "assess", path: "/assessments", label: "Assessment entry", icon: "bi-clipboard-check" },
  { group: "assess", path: "/attendance/reports", label: "Attendance reports", icon: "bi-graph-up", attendanceReportsOnly: true },
  { group: "assess", path: "/attendance", label: "Daily attendance", icon: "bi-calendar-check", attendanceOnly: true },
  { group: "assess", path: "/mock-exams", label: "Mock Exams", icon: "bi-mortarboard-fill", mockOnly: true },
  { group: "assess", path: "/mock-exams/district", label: "Mock Exams: district", icon: "bi-graph-up-arrow", mockDistrictOnly: true },
  { group: "assess", path: "/report-remarks", label: "Remarks & attendance", icon: "bi-journal-text" },

  // Communication
  { group: "comms", path: "/sms", label: "SMS to parents", icon: "bi-chat-dots" },

  // District
  { group: "district", path: "/accounts", label: "Accounts", icon: "bi-people-fill", districtOnly: true },
  { group: "district", path: "/emis", label: "District EMIS", icon: "bi-database-check", emisOnly: true },
  { group: "district", path: "/district", label: "District overview", icon: "bi-diagram-3", districtOnly: true },
  { group: "district", path: "/district-census", label: "School census", icon: "bi-clipboard-data", censusOnly: true },

  // Finance
  { group: "finance", path: "/fee-collection", label: "Collect fees", icon: "bi-cash-stack", feesOnly: true },
  { group: "finance", path: "/fees", label: "Fee setup", icon: "bi-sliders", feesOnly: true },
  { group: "finance", path: "/report-fees", label: "Report fees", icon: "bi-receipt", reportFeesOnly: true },
  { group: "finance", path: "/credits", label: "SMS & Transcript Credits", icon: "bi-wallet2", reportFeesOnly: true },
  { group: "finance", path: "/subscription", label: "Subscription", icon: "bi-credit-card", subscriptionOnly: true },

  // Learners & staff
  { group: "people", path: "/duplicates", label: "Duplicate learners", icon: "bi-files", adminOnly: true },
  { group: "people", path: "/credentials", label: "Login credentials", icon: "bi-key", adminOnly: true },
  { group: "people", path: "/promote-school", label: "Move learners on", icon: "bi-arrow-up-right-circle", adminOnly: true },
  { group: "people", path: "/send-details", label: "Send login details", icon: "bi-send", adminOnly: true },
  { group: "people", path: "/staff", label: "Staff", icon: "bi-person-badge", adminOnly: true },
  { group: "people", path: "/students", label: "Students", icon: "bi-people" },

  // Reports & statistics
  { group: "reports", path: "/performance", label: "Performance analysis", icon: "bi-graph-up-arrow", performanceOnly: true },
  { group: "reports", path: "/reports", label: "Reports", icon: "bi-file-earmark-text" },
  { group: "reports", path: "/reports/sample", label: "Sample report", icon: "bi-file-earmark-ruled", reportSampleOnly: true },
  { group: "reports", path: "/statistics", label: "Statistics", icon: "bi-bar-chart-line" },

  // Super Admin
  { group: "super", path: "/census-fees", label: "Census dashboard", icon: "bi-clipboard-data", platformOnly: true },
  { group: "super", path: "/district-admins", label: "District admins", icon: "bi-person-gear", platformOnly: true },
  { group: "super", path: "/export-data", label: "Export all data", icon: "bi-cloud-download", platformOnly: true },
  { group: "super", path: "/inactive-schools", label: "Inactive schools", icon: "bi-building-x", platformOnly: true },
  { group: "super", path: "/independent-schools", label: "Independent schools", icon: "bi-buildings", platformOnly: true },
  { group: "super", path: "/messaging-admin", label: "Messaging & payments", icon: "bi-megaphone", platformOnly: true },
  { group: "super", path: "/photo-sales", label: "Photo editor", icon: "bi-camera", platformOnly: true },
  { group: "super", path: "/report-payments", label: "Report payments", icon: "bi-cash-stack", platformOnly: true },
  { group: "super", path: "/sports-fees", label: "Sports fee accounts", icon: "bi-trophy", platformOnly: true },
  { group: "super", path: "/billing", label: "Super Admin", icon: "bi-shield-lock", platformOnly: true },
  { group: "super", path: "/training", label: "Training environment", icon: "bi-mortarboard", platformOnly: true },

  // System
  { group: "system", path: "/audit-log", label: "Audit log", icon: "bi-clock-history", adminOnly: true },
  { group: "system", path: "/settings", label: "Settings", icon: "bi-gear", adminOnly: true },
];

const alpha = (a: NavItem, b: NavItem) => a.label.localeCompare(b.label, undefined, { sensitivity: "base" });
const OPEN_KEY = "edulink.sidebar.open";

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
    if (item.performanceOnly) return !!profile && ["school_admin", "teacher"].includes(profile.role);
    if (item.emisOnly) return isDistrictAdmin;
    if (item.censusOnly) return isDistrictAdmin && hasCensus;
    if (item.attendanceReportsOnly)
      return !!profile && ["teacher", "school_admin", "district_admin", "platform_admin"].includes(profile.role);
    if (item.attendanceOnly) return !!profile && ["school_admin", "teacher"].includes(profile.role);
    if (item.mockOnly) return !!profile && MOCK_ROLES.includes(profile.role);
    if (item.mockDistrictOnly) return isDistrictAdmin;
    if (item.districtOnly) return isDistrictAdmin;
    if (item.platformOnly) return isPlatformAdmin;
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

  // ---- grouping: alphabetical groups, alphabetical items, collapsible ----
  const location = useLocation();
  const standalone = items.filter((i) => !i.group).sort(alpha);
  const groups = GROUPS.filter((g) => items.some((i) => i.group === g.key))
    .sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: "base" }))
    .map((g) => ({ ...g, items: items.filter((i) => i.group === g.key).sort(alpha) }));

  const [open, setOpen] = useState<Record<string, boolean>>(() => {
    try {
      return JSON.parse(localStorage.getItem(OPEN_KEY) || "{}");
    } catch {
      return {};
    }
  });
  const activeGroup = (() => {
    const hit = items
      .filter((i) => i.group && (location.pathname === i.path || location.pathname.startsWith(i.path + "/")))
      .sort((a, b) => b.path.length - a.path.length)[0];
    return hit?.group;
  })();
  // the group holding the page you are on always opens by itself
  useEffect(() => {
    if (activeGroup) setOpen((o) => (o[activeGroup] ? o : { ...o, [activeGroup]: true }));
  }, [activeGroup]);
  useEffect(() => {
    try {
      localStorage.setItem(OPEN_KEY, JSON.stringify(open));
    } catch {
      /* private mode: the menu still works, it just forgets its open/closed state */
    }
  }, [open]);

  return (
    <aside className="actrs-sidebar actrs-sidebar-fixed d-flex flex-column p-3" style={{ width: 260 }}>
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
          {standalone.map((item) => (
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
          {groups.map((g) => {
            const isOpen = !!open[g.key];
            return (
              <li className={`nav-group ${isOpen ? "open" : ""} ${activeGroup === g.key ? "has-active" : ""}`} key={g.key}>
                <button
                  type="button"
                  className="nav-group-head"
                  aria-expanded={isOpen}
                  onClick={() => setOpen((o) => ({ ...o, [g.key]: !o[g.key] }))}
                >
                  <i className={`bi ${g.icon}`} />
                  <span className="flex-grow-1 text-start">{g.label}</span>
                  <span className="count">{g.items.length}</span>
                  <i className="bi bi-chevron-down chev" />
                </button>
                <div className="nav-group-body" aria-hidden={!isOpen}>
                  <ul className="nav nav-pills flex-column">
                    {g.items.map((item) => (
                      <li className="nav-item" key={item.path}>
                        <NavLink
                          to={item.path}
                          end
                          tabIndex={isOpen ? 0 : -1}
                          className={({ isActive }) => `nav-link d-flex align-items-center gap-2 ${isActive ? "active" : ""}`}
                        >
                          <i className={`bi ${item.icon}`} />
                          <span>{item.label}</span>
                        </NavLink>
                      </li>
                    ))}
                  </ul>
                </div>
              </li>
            );
          })}
        </ul>
      </nav>
      <a
        href="https://t.me/+dt4r1yBViZZiZDFk"
        target="_blank"
        rel="noopener noreferrer"
        className="d-flex align-items-center gap-2 px-2 py-2 mb-2 rounded text-white text-decoration-none"
        style={{ background: "rgba(34,158,217,0.25)" }}
      >
        <i className="bi bi-telegram" />
        <span className="small">Join our Telegram: videos &amp; guides</span>
      </a>
      <div className="text-white-50 small px-1">EduLink GH &middot; Phase 1</div>
    </aside>
  );
}
