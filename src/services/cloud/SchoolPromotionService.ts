/**
 * Whole-school helpers for "Move to Next Term" / "Promote to Next Class".
 * The moving itself still uses bulk_promote_class (one class at a time), so
 * a problem with one learner never undoes the rest.
 */
import { rest } from "@/lib/supabaseClient";
import type { EnrollmentRow, StudentRow } from "@/types/database";

class SchoolPromotionServiceImpl {
  /** Every ACTIVE learner currently placed in each class for a term. */
  async rosterByClass(termId: string): Promise<Map<string, StudentRow[]>> {
    const enrollments = await rest.select<EnrollmentRow>("enrollments", {
      filters: { term_id: `eq.${termId}`, is_current: "eq.true" },
    });
    const classOf = new Map(enrollments.map((e) => [e.student_id, e.class_id]));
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
