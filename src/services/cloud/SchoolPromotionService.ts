/**
 * Whole-school helpers for "Move to Next Term" / "Promote to Next Class".
 * The moving itself still uses bulk_promote_class (one class at a time), so
 * a problem with one learner never undoes the rest.
 */
import { rest } from "@/lib/supabaseClient";
import type { EnrollmentRow, StudentRow } from "@/types/database";

class SchoolPromotionServiceImpl {
  /** Every ACTIVE learner placed in each class for a term, leaving out learners
   *  who already have a placement in the destination term (so they disappear
   *  from the list once they have been moved). */
  async rosterByClass(termId: string, destTermId?: string): Promise<Map<string, StudentRow[]>> {
    const enrollments = await rest.select<EnrollmentRow>("enrollments", {
      filters: { term_id: `eq.${termId}` },
    });
    let already = new Set<string>();
    if (destTermId && destTermId !== termId) {
      const dest = await rest.select<EnrollmentRow>("enrollments", { filters: { term_id: `eq.${destTermId}` } });
      already = new Set(dest.map((e) => e.student_id));
    }
    const classOf = new Map(enrollments.filter((e) => !already.has(e.student_id)).map((e) => [e.student_id, e.class_id]));
    const ids = Array.from(classOf.keys());
    const students: StudentRow[] = [];
    for (let i = 0; i < ids.length; i += 80) {
      const chunk = ids.slice(i, i + 80);
      const rows = await rest.select<StudentRow>("students", {
        filters: { id: `in.(${chunk.join(",")})`, status: "eq.ACTIVE" },
        order: "last_name.asc",
      });
      students.push(...rows);
    }
    const out = new Map<string, StudentRow[]>();
    students.forEach((s) => {
      const cid = classOf.get(s.id);
      if (!cid) return;
      if (!out.has(cid)) out.set(cid, []);
      out.get(cid)!.push(s);
    });
    return out;
  }
}

export const SchoolPromotionService = new SchoolPromotionServiceImpl();
