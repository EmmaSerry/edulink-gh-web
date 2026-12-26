import { rest } from "@/lib/supabaseClient";
import type { BaselineRow } from "@/lib/emisStats";
import { CIRCUITS, type EmisPublicInfo, type SchoolReturn, type StaffRow, type EmisSchool, type Nums } from "@/lib/emisModel";

export interface EmisLink { token: string; active: boolean }
export interface SchoolLookup { exists: boolean; matched?: boolean; wrong?: boolean; data?: Record<string, unknown> & { n?: Nums } }
export interface StaffLookup { exists: boolean; matched?: boolean; data?: Record<string, string | null> }

class EmisServiceImpl {
  // ---- public (no sign-in) ----
  publicInfo(token: string) { return rest.rpc<EmisPublicInfo>("emis_public_info", { p_token: token }); }
  schoolLookup(token: string, schoolId: string, phone?: string) {
    return rest.rpc<SchoolLookup>("emis_school_lookup", { p_token: token, p_school_id: schoolId, p_phone: phone ?? null });
  }
  schoolSave(token: string, data: Record<string, unknown>) { return rest.rpc<string>("emis_school_save", { p_token: token, p_data: data }); }
  staffLookup(token: string, id: string, phone: string) { return rest.rpc<StaffLookup>("emis_staff_lookup", { p_token: token, p_id: id, p_phone: phone }); }
  staffSave(token: string, data: Record<string, unknown>) { return rest.rpc<string>("emis_staff_save", { p_token: token, p_data: data }); }

  // ---- district office ----
  link(kind: "school" | "teacher", action: "get" | "renew" | "on" | "off" = "get") {
    return rest.rpc<EmisLink>("emis_link_manage", { p_kind: kind, p_action: action });
  }
  setPeriod(period: string) { return rest.rpc<string>("emis_set_period", { p_period: period }); }
  addSchool(name: string, status: "public" | "private") { return rest.rpc<string>("emis_school_add", { p_name: name, p_status: status }); }
  setSchoolStatus(id: string, status: "public" | "private") { return rest.rpc<void>("emis_school_set_status", { p_id: id, p_status: status }); }
  setSchoolActive(id: string, active: boolean) { return rest.rpc<void>("emis_school_active", { p_id: id, p_active: active }); }
  remove(kind: "school" | "staff", id: string) { return rest.rpc<void>("emis_delete_record", { p_kind: kind, p_id: id }); }
  async period(): Promise<string> {
    const r = await rest.select<{ period: string }>("emis_settings", { select: "period", limit: 1 });
    return r[0]?.period ?? "2025/2026";
  }
  schools() { return rest.select<EmisSchool>("emis_schools", { select: "id,name,status,active", order: "name.asc", limit: 1000 }); }
  returns(period: string) {
    return rest.select<SchoolReturn>("emis_school_returns", { select: "*", filters: { period: `eq.${period}` }, limit: 1000 });
  }
  /** The database hands back at most 1000 rows a call, so staff are fetched one circuit at a time. */
  async staff(period: string): Promise<StaffRow[]> {
    const one = (extra: Record<string, string>) =>
      rest.select<StaffRow>("emis_staff", { select: "*", filters: { period: `eq.${period}`, ...extra }, order: "name.asc", limit: 1000 });
    const parts = await Promise.all([
      ...CIRCUITS.map((c) => one({ circuit: `eq.${c}` })),
      one({ circuit: `not.in.(${CIRCUITS.map((c) => `"${c}"`).join(",")})` }),
    ]);
    return parts.flat();
  }
  baseline(period: string) {
    return rest.select<BaselineRow>("emis_baseline", { select: "kind,school_id,data", filters: { period: `eq.${period}` }, limit: 1000 }).catch(() => [] as BaselineRow[]);
  }
  async periods(): Promise<string[]> {
    const a = await rest.select<{ period: string }>("emis_school_returns", { select: "period", limit: 1000 });
    const b = await rest.select<{ period: string }>("emis_staff", { select: "period", limit: 5000 });
    return Array.from(new Set([...a, ...b].map((x) => x.period))).sort().reverse();
  }
}
export const EmisService = new EmisServiceImpl();
