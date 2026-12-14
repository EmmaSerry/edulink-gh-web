import { rest } from "@/lib/supabaseClient";
import type { ReportSnapshot, ReportSnapshotFeeSummary } from "@reporting/ReportSnapshot.types";

/**
 * Latest school-fee figures (private schools) for the report cards of one term. The saved report keeps a frozen copy
 * made when it was generated; fees move after that (payments, late billing), so the card always asks for the current
 * figures when it is opened, printed or exported.
 */
export async function loadFeeBlocks(termId: string, studentIds: string[]): Promise<Record<string, ReportSnapshotFeeSummary>> {
  if (studentIds.length === 0) return {};
  try {
    const out = await rest.rpc<Record<string, ReportSnapshotFeeSummary> | null>("get_report_fee_blocks", {
      p_term_id: termId,
      p_student_ids: studentIds,
    });
    return out ?? {};
  } catch {
    return {}; // fees step not installed yet, or no connection: keep whatever the saved card has
  }
}

export function withFees<T extends object>(snapshot: T, block: ReportSnapshotFeeSummary | null | undefined): T {
  if (!block) return snapshot;
  return { ...snapshot, feeSummary: block } as T;
}

export type { ReportSnapshot };
