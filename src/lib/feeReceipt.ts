import type { ReceiptDetail } from "@services/cloud/FeeCollectionService";

export const METHOD_LABEL: Record<string, string> = {
  cash: "Cash",
  mobile_money: "Mobile money",
  bank_transfer: "Bank transfer",
  cheque: "Cheque",
  paystack: "Paystack",
  other: "Other",
};

export function money(n: number): string {
  return `GHS ${Number(n).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function receiptNo(n: number): string {
  return `R-${String(n).padStart(5, "0")}`;
}

export function shortDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}

function esc(s: unknown): string {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);
}

export interface ReceiptSchool {
  name: string;
  logo?: string | null;
  phone?: string | null;
  address?: string | null;
  termName?: string | null;
}

/** Opens a clean, print-ready receipt in a new window and prints it. */
export function printReceipt(r: ReceiptDetail, school: ReceiptSchool): void {
  const w = window.open("", "_blank", "width=720,height=900");
  if (!w) {
    alert("Please allow pop-ups for this site to print the receipt.");
    return;
  }
  const lines = r.lines
    .map((l) => `<tr><td>${esc(l.fee_name)}</td><td class="r">${esc(money(l.amount))}</td></tr>`)
    .join("");
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>Receipt ${esc(receiptNo(r.receipt_no))}</title>
<style>
  *{box-sizing:border-box} body{font-family:Arial,Helvetica,sans-serif;color:#111;margin:0;padding:24px}
  .box{max-width:620px;margin:0 auto;border:2px solid #111;padding:22px}
  .head{text-align:center;border-bottom:1px solid #999;padding-bottom:10px;margin-bottom:12px}
  .head img{height:56px;margin-bottom:4px} .head h1{font-size:20px;margin:0} .head p{margin:2px 0;font-size:12px;color:#444}
  h2{text-align:center;font-size:15px;letter-spacing:2px;margin:10px 0}
  .meta{display:flex;justify-content:space-between;font-size:13px;margin-bottom:10px}
  table{width:100%;border-collapse:collapse;font-size:13px;margin:8px 0}
  td,th{padding:6px 4px;border-bottom:1px solid #ddd;text-align:left} .r{text-align:right}
  .total td{font-weight:bold;border-top:2px solid #111;border-bottom:none;font-size:14px}
  .kv{font-size:13px;margin:4px 0} .kv b{display:inline-block;min-width:120px}
  .bal{margin-top:10px;padding:8px;background:#f3f3f3;font-size:13px;text-align:center}
  .sign{display:flex;justify-content:space-between;margin-top:34px;font-size:12px}
  .sign div{border-top:1px solid #111;width:45%;padding-top:4px;text-align:center}
  .foot{text-align:center;font-size:11px;color:#666;margin-top:14px}
  @media print{body{padding:0}.box{border:2px solid #000}}
</style></head><body><div class="box">
  <div class="head">${school.logo ? `<img src="${esc(school.logo)}" alt="">` : ""}<h1>${esc(school.name)}</h1>
  ${school.address ? `<p>${esc(school.address)}</p>` : ""}${school.phone ? `<p>Tel: ${esc(school.phone)}</p>` : ""}</div>
  <h2>OFFICIAL RECEIPT</h2>
  <div class="meta"><span><b>No.</b> ${esc(receiptNo(r.receipt_no))}</span><span><b>Date:</b> ${esc(shortDate(r.paid_at))}</span></div>
  <div class="kv"><b>Received from / for:</b> ${esc(r.student_name)}</div>
  <div class="kv"><b>Class:</b> ${esc(r.class_name ?? "-")}${school.termName ? ` &nbsp;&nbsp; <b style="min-width:0">Term:</b> ${esc(school.termName)}` : ""}</div>
  <table><thead><tr><th>Paid towards</th><th class="r">Amount</th></tr></thead><tbody>${lines}
  <tr class="total"><td>Total received</td><td class="r">${esc(money(r.amount))}</td></tr></tbody></table>
  <div class="kv"><b>Paid by:</b> ${esc(METHOD_LABEL[r.method] ?? r.method)}${r.reference ? ` (Ref: ${esc(r.reference)})` : ""}</div>
  <div class="bal">Term fees ${esc(money(r.term_due))} &nbsp;|&nbsp; Paid so far ${esc(money(r.term_paid))} &nbsp;|&nbsp; <b>Balance ${esc(money(r.balance_now))}</b></div>
  <div class="sign"><div>Received by${r.recorded_by ? `: ${esc(r.recorded_by)}` : ""}</div><div>Parent / guardian</div></div>
  <div class="foot">Thank you. Please keep this receipt.</div>
</div><script>window.onload=function(){setTimeout(function(){window.print()},250)}</script></body></html>`;
  w.document.open();
  w.document.write(html);
  w.document.close();
}
