import type { ReceiptDetail } from "@services/cloud/FeeCollectionService";
import { tintSignatureBlue } from "@/lib/signatureImage";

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
  /** The designated person who takes the fees (set on the Collect fees page). */
  signerName?: string | null;
  signerTitle?: string | null;
  /** Transparent signature picture (already processed); drawn in blue. */
  signature?: string | null;
}

const FILLER = new Set(["of", "and", "the", "&", "for", "in", "at"]);

/** "Wassa Amenfi Preparatory School" -> "WAPS" (initials; one long word -> first 8 letters). */
export function schoolShort(name: string): string {
  const words = name.replace(/[^A-Za-z0-9&\s]/g, " ").split(/\s+/).filter((w) => w && !FILLER.has(w.toLowerCase()));
  if (words.length === 0) return "SCHOOL";
  if (words.length === 1) return words[0].slice(0, 8).toUpperCase();
  return words.map((w) => w[0]).join("").slice(0, 6).toUpperCase();
}

/** Name used when saving the receipt as a PDF: "Learner Name - SCHL - R-00012". */
export function receiptFileName(r: ReceiptDetail, schoolName: string): string {
  const clean = (t: string) => t.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim();
  return `${clean(r.student_name)} - ${schoolShort(schoolName)} - ${receiptNo(r.receipt_no)}`;
}

/** Re-inks the signature picture in blue (so old, dark-ink signatures print blue too). */
async function blueSignature(dataUrl: string | null | undefined): Promise<string | null> {
  if (!dataUrl) return null;
  try {
    return await tintSignatureBlue(dataUrl);
  } catch {
    return dataUrl;
  }
}

function copyHtml(r: ReceiptDetail, school: ReceiptSchool, sig: string | null, label: string): string {
  const lines = r.lines.map((l) => `<tr><td>${esc(l.fee_name)}</td><td class="r">${esc(money(l.amount))}</td></tr>`).join("");
  const title = school.signerTitle || "Bursar";
  const who = school.signerName || r.recorded_by || "";
  return `<section class="copy">
  <div class="tag">${label}</div>
  <div class="head">${school.logo ? `<img class="logo" src="${esc(school.logo)}" alt="">` : ""}
    <div><h1>${esc(school.name)}</h1>
    <p>${[school.address, school.phone ? `Tel: ${school.phone}` : ""].filter(Boolean).map(esc).join(" &nbsp;|&nbsp; ")}</p></div></div>
  <div class="title"><span>OFFICIAL FEES RECEIPT</span><span><b>No.</b> ${esc(receiptNo(r.receipt_no))} &nbsp;&nbsp; <b>Date:</b> ${esc(shortDate(r.paid_at))}</span></div>
  <div class="kv"><b>Learner:</b> ${esc(r.student_name)} &nbsp;&nbsp; <b>Class:</b> ${esc(r.class_name ?? "-")}${school.termName ? ` &nbsp;&nbsp; <b>Term:</b> ${esc(school.termName)}` : ""}</div>
  <table><thead><tr><th>Paid towards</th><th class="r">Amount</th></tr></thead><tbody>${lines}
  <tr class="total"><td>Total received</td><td class="r">${esc(money(r.amount))}</td></tr></tbody></table>
  <div class="kv"><b>Paid by:</b> ${esc(METHOD_LABEL[r.method] ?? r.method)}${r.reference ? ` (Ref: ${esc(r.reference)})` : ""}</div>
  <div class="bal">Term fees ${esc(money(r.term_due))} &nbsp;|&nbsp; Paid so far ${esc(money(r.term_paid))} &nbsp;|&nbsp; <b>Balance ${esc(money(r.balance_now))}</b></div>
  <div class="sign"><div class="sigbox">${sig ? `<img src="${esc(sig)}" alt="">` : ""}<div class="sigline">${esc(who || " ")}</div><div class="sigrole">${esc(title)}</div></div></div>
</section>`;
}

/** Opens one A4 page with a School Copy (top) and a Parent Copy (bottom), then prints / saves as PDF. */
export async function printReceipt(r: ReceiptDetail, school: ReceiptSchool): Promise<void> {
  const w = window.open("", "_blank", "width=820,height=1000");
  if (!w) {
    alert("Please allow pop-ups for this site to print the receipt.");
    return;
  }
  const sig = await blueSignature(school.signature);
  const fileName = receiptFileName(r, school.name);
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(fileName)}</title>
<style>
  @page{size:A4 portrait;margin:8mm}
  *{box-sizing:border-box} html,body{margin:0;padding:0}
  body{font-family:Arial,Helvetica,sans-serif;color:#111;font-size:11.5px}
  .page{width:194mm;height:281mm;margin:0 auto;display:flex;flex-direction:column}
  .copy{position:relative;flex:1 1 0;min-height:0;border:1.5px solid #111;padding:9px 14px 8px;overflow:hidden}
  .tag{position:absolute;top:6px;right:10px;font-size:10px;font-weight:bold;letter-spacing:1px;border:1px solid #111;padding:1px 8px}
  .head{display:flex;align-items:center;justify-content:center;gap:10px;border-bottom:1px solid #999;padding:0 70px 6px;margin-bottom:6px;text-align:center}
  .logo{height:44px;width:auto}
  h1{font-size:17px;margin:0} .head p{margin:1px 0 0;font-size:10.5px;color:#444}
  .title{display:flex;justify-content:space-between;font-size:12px;margin:4px 0 6px}
  .title span:first-child{font-weight:bold;letter-spacing:1.5px}
  table{width:100%;border-collapse:collapse;margin:4px 0}
  td,th{padding:3px 4px;border-bottom:1px solid #ddd;text-align:left;font-size:11.5px} .r{text-align:right}
  .total td{font-weight:bold;border-top:2px solid #111;border-bottom:none;font-size:12.5px}
  .kv{margin:3px 0} .bal{margin-top:6px;padding:5px;background:#f1f1f1;text-align:center}
  .sign{display:flex;justify-content:flex-end;margin-top:6px}
  .sigbox{width:48%;text-align:center}
  .sigbox img{display:block;margin:0 auto -3px;max-height:40px;max-width:170px;object-fit:contain}
  .sigline{border-top:1px solid #111;padding-top:2px;font-weight:bold;min-height:14px}
  .sigrole{font-size:10.5px;color:#444}
  .cut{flex:0 0 12mm;display:flex;align-items:center;justify-content:center;position:relative}
  .cut::before{content:"";position:absolute;left:0;right:0;top:50%;border-top:2.5px dotted #000}
  .cut span{position:relative;background:#fff;padding:0 8px;font-size:10px;font-weight:bold;letter-spacing:1px}
  @media print{.page{margin:0}}
</style></head><body><div class="page">
${copyHtml(r, school, sig, "SCHOOL COPY")}
<div class="cut"><span>&#9986; CUT HERE</span></div>
${copyHtml(r, school, sig, "PARENT COPY")}
</div><script>window.onload=function(){setTimeout(function(){window.print()},350)}</script></body></html>`;
  w.document.open();
  w.document.write(html);
  w.document.close();
}
