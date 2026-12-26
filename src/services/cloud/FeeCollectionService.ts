/**
 * School Fees Collection tool (private schools) - see
 * RUN_FEES_COLLECTION.sql. Every read/write goes through a database
 * function, so the browser never decides who is owed what.
 */
import { rest } from "@/lib/supabaseClient";
import type { FeePaymentMethod } from "@/types/database";

export interface FeeSummary {
  expected: number;
  collected: number;
  outstanding: number;
  collected_today: number;
  learners: number;
  owing: number;
  cleared: number;
  receipts: number;
}

export interface LearnerBalance {
  student_id: string;
  student_name: string;
  class_id: string;
  class_name: string;
  total_due: number;
  total_paid: number;
  balance: number;
}

export interface ReceiptListRow {
  receipt_id: string;
  receipt_no: number;
  student_id: string;
  student_name: string;
  class_name: string | null;
  amount: number;
  method: FeePaymentMethod;
  reference: string | null;
  paid_at: string;
  recorded_by_name: string | null;
}

export interface ReceiptLine {
  fee_name: string;
  amount: number;
}

export interface ReceiptDetail {
  receipt_id: string;
  receipt_no: number;
  amount: number;
  method: FeePaymentMethod;
  reference: string | null;
  paid_at: string;
  student_id: string;
  student_name: string;
  class_name: string | null;
  recorded_by: string | null;
  term_due: number;
  term_paid: number;
  balance_now: number;
  lines: ReceiptLine[];
}

export interface PaymentResult {
  receipt_id: string;
  receipt_no: number;
  amount: number;
  balance_after: number;
}

export interface FeeSigner {
  signer_name: string | null;
  signer_title: string | null;
  signature_data_url: string | null;
}

class FeeCollectionServiceImpl {
  async getSigner(): Promise<FeeSigner | null> {
    const rows = await rest.rpc<FeeSigner[]>("get_fee_signer", {});
    return rows[0] ?? null;
  }

  setSigner(name: string, title: string, signature: string | null): Promise<void> {
    return rest.rpc<void>("set_fee_signer", { p_name: name, p_title: title, p_signature: signature });
  }

  async summary(termId: string): Promise<FeeSummary> {
    const rows = await rest.rpc<FeeSummary[]>("get_fee_collection_summary", { p_term_id: termId });
    return rows[0];
  }

  learners(termId: string, opts: { query?: string; classId?: string; onlyOwing?: boolean; limit?: number } = {}): Promise<LearnerBalance[]> {
    return rest.rpc<LearnerBalance[]>("fee_learner_balances", {
      p_term_id: termId,
      p_query: opts.query?.trim() || null,
      p_class_id: opts.classId || null,
      p_only_owing: opts.onlyOwing ?? false,
      p_limit: opts.limit ?? 30,
    });
  }

  pay(input: {
    studentId: string;
    termId: string;
    amount: number;
    method: FeePaymentMethod;
    reference?: string;
    notes?: string;
  }): Promise<PaymentResult> {
    return rest.rpc<PaymentResult>("record_student_payment", {
      p_student_id: input.studentId,
      p_term_id: input.termId,
      p_amount: input.amount,
      p_method: input.method,
      p_reference: input.reference?.trim() || null,
      p_notes: input.notes?.trim() || null,
    });
  }

  receipts(termId: string, query?: string, limit = 100): Promise<ReceiptListRow[]> {
    return rest.rpc<ReceiptListRow[]>("list_fee_receipts", { p_term_id: termId, p_limit: limit, p_query: query?.trim() || null });
  }

  receipt(receiptId: string): Promise<ReceiptDetail> {
    return rest.rpc<ReceiptDetail>("get_fee_receipt", { p_receipt_id: receiptId });
  }
}

export const FeeCollectionService = new FeeCollectionServiceImpl();
