import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useParams } from "react-router-dom";
import { rest } from "@/lib/supabaseClient";
import { withVerification } from "@/lib/reportVerify";
import { parentPay } from "@/lib/parentPay";
import { withFees } from "@/lib/reportFees";
import { generatePdfFromPages, sanitizeFileNamePart, downloadBlob } from "@services/cloud/PdfService";
import { ReportPrintSurface } from "@reporting/ReportPrintSurface";
import type { ReportSnapshot } from "@reporting/ReportSnapshot.types";
import type { TemplateSettings } from "@models/TemplateSettings";
import { DEFAULT_TEMPLATE_SETTINGS } from "@models/TemplateSettings";

/**
 * Public page opened from the link a school sends to parents by SMS: /r/<link>.
 * No sign-in. Shows the learner's report card exactly as the school printed it (with the QR code),
 * and lets the parent save it as a PDF. Works only once the school has released the report AND the parent has paid
 * the small viewing fee (Mobile Money through Paystack). One payment opens that report for good.
 */

interface SharedReport {
  ok: boolean;
  error?: "not_found" | "locked" | "payment_required";
  price?: number;
  class_name?: string;
  academic_year?: string;
  generated_at?: string;
  snapshot?: ReportSnapshot;
  settings?: Record<string, unknown> | null;
  verify_code?: string;
  fees?: ReportSnapshot["feeSummary"] | null;
  school_name?: string;
  term_name?: string;
  student_name?: string;
}

const PAGE_PX = 794; // A4 width at 96 dpi

function toSettings(row: Record<string, unknown> | null | undefined): TemplateSettings {
  if (!row) return { ...DEFAULT_TEMPLATE_SETTINGS };
  const r = row as Record<string, any>;
  return {
    ...DEFAULT_TEMPLATE_SETTINGS,
    paperSize: r.paper_size ?? DEFAULT_TEMPLATE_SETTINGS.paperSize,
    orientation: r.orientation ?? DEFAULT_TEMPLATE_SETTINGS.orientation,
    marginMm: r.margin_mm ?? DEFAULT_TEMPLATE_SETTINGS.marginMm,
    fontFamily: r.font_family ?? DEFAULT_TEMPLATE_SETTINGS.fontFamily,
    fontSizePt: r.font_size_pt ?? DEFAULT_TEMPLATE_SETTINGS.fontSizePt,
    primaryColorHex: r.primary_color_hex ?? DEFAULT_TEMPLATE_SETTINGS.primaryColorHex,
    secondaryColorHex: r.secondary_color_hex ?? DEFAULT_TEMPLATE_SETTINGS.secondaryColorHex,
    showWatermark: r.show_watermark ?? DEFAULT_TEMPLATE_SETTINGS.showWatermark,
    watermarkOpacity: r.watermark_opacity ?? DEFAULT_TEMPLATE_SETTINGS.watermarkOpacity,
    signatureTitleClassTeacher: r.signature_title_class_teacher ?? DEFAULT_TEMPLATE_SETTINGS.signatureTitleClassTeacher,
    signatureTitleHeadTeacher: r.signature_title_head_teacher ?? DEFAULT_TEMPLATE_SETTINGS.signatureTitleHeadTeacher,
    headTeacherSignatureDataUrl: r.head_teacher_signature_data_url ?? null,
    classTeacherName: r.signature_name_class_teacher ?? null,
    headTeacherName: r.signature_name_head_teacher ?? null,
    batchPdfMode: r.batch_pdf_mode ?? DEFAULT_TEMPLATE_SETTINGS.batchPdfMode,
  } as TemplateSettings;
}

export function ParentReportPage() {
  const { token = "" } = useParams();
  const [state, setState] = useState<"loading" | "ok" | "locked" | "pay" | "confirming" | "missing" | "error">("loading");
  const [paying, setPaying] = useState(false);
  const [payMsg, setPayMsg] = useState<string | null>(null);
  const [data, setData] = useState<SharedReport | null>(null);
  const [pages, setPages] = useState<HTMLElement[]>([]);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [scale, setScale] = useState(1);
  const [boxHeight, setBoxHeight] = useState<number | undefined>(undefined);
  const innerRef = useRef<HTMLDivElement>(null);

  const fetchReport = useCallback(async () => {
    const r = await rest.rpc<SharedReport>("get_shared_report", { p_token: token });
    setData(r);
    return r;
  }, [token]);

  useEffect(() => {
    let cancelled = false;
    const wait = (ms: number) => new Promise((res) => window.setTimeout(res, ms));
    (async () => {
      try {
        const returned = new URLSearchParams(window.location.search).get("reference");
        let r = await fetchReport();
        if (cancelled) return;
        if (r.error === "payment_required") {
          // Coming back from Paystack (or the parent paid earlier and closed the page): confirm with Paystack first.
          if (returned) setState("confirming");
          let paid = false;
          for (let i = 0; i < (returned ? 6 : 1); i++) {
            try {
              paid = (await parentPay.verify(token, returned)).paid;
            } catch {
              /* try again */
            }
            if (paid || cancelled) break;
            if (returned) await wait(3000);
          }
          if (cancelled) return;
          if (paid) r = await fetchReport();
          if (returned) window.history.replaceState(null, "", window.location.pathname);
        }
        if (cancelled) return;
        setState(r.ok ? "ok" : r.error === "locked" ? "locked" : r.error === "payment_required" ? "pay" : "missing");
        if (!r.ok && r.error === "payment_required" && returned) setPayMsg("We could not confirm your payment yet. If you have paid, wait a minute and tap \"I have paid - check again\".");
      } catch {
        if (!cancelled) setState("error");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [token, fetchReport]);

  async function startPayment() {
    setPaying(true);
    setPayMsg(null);
    try {
      const r = await parentPay.checkout(token);
      if (r.already) {
        const again = await fetchReport();
        if (again.ok) setState("ok");
      } else if (r.authorizationUrl) {
        window.location.assign(r.authorizationUrl);
        return;
      }
    } catch (e) {
      setPayMsg(e instanceof Error ? e.message : "Could not start the payment. Please try again.");
    }
    setPaying(false);
  }

  async function checkAgain() {
    setPaying(true);
    setPayMsg(null);
    try {
      const v = await parentPay.verify(token, null);
      if (v.paid) {
        const again = await fetchReport();
        if (again.ok) {
          setState("ok");
          setPaying(false);
          return;
        }
      }
      setPayMsg(v.failed ? "The payment was not completed. You can try again." : "We have not received a payment yet. If you have just paid, wait a minute and try again.");
    } catch {
      setPayMsg("Could not check right now. Please try again.");
    }
    setPaying(false);
  }

  // Fit the A4 page to the phone's width.
  useEffect(() => {
    const fit = () => setScale(Math.min(1, (window.innerWidth - 16) / PAGE_PX));
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, []);
  useEffect(() => {
    const el = innerRef.current;
    if (!el) return;
    const measure = () => setBoxHeight(el.scrollHeight * scale);
    measure();
    const t = window.setTimeout(measure, 400);
    return () => window.clearTimeout(t);
  }, [scale, pages, state]);

  const settings = useMemo(() => toSettings(data?.settings), [data]);
  const snapshot = useMemo(
    () => (data?.snapshot ? withFees(withVerification(data.snapshot, data.verify_code), data.fees) : null),
    [data]
  );
  const onReady = useCallback((els: HTMLElement[]) => setPages(els), []);

  async function savePdf() {
    if (pages.length === 0 || !data) return;
    setSaving(true);
    setMsg(null);
    try {
      const blob = await generatePdfFromPages(pages, { paperSize: settings.paperSize, orientation: settings.orientation });
      downloadBlob(blob, `${sanitizeFileNamePart(data.student_name ?? "report")}-${sanitizeFileNamePart(data.term_name ?? "term")}.pdf`);
    } catch {
      setMsg("Could not save the PDF. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  const shell: CSSProperties = { minHeight: "100vh", background: "#eef2f7", fontFamily: '"Segoe UI", Arial, sans-serif', color: "#10203f" };
  const card: CSSProperties = { maxWidth: 520, margin: "0 auto", padding: "40px 20px", textAlign: "center" };

  if (state === "loading") return <div style={shell}><div style={card}>Opening report card…</div></div>;
  if (state === "missing" || state === "error")
    return (
      <div style={shell}>
        <div style={card}>
          <h1 style={{ fontSize: "1.4rem", fontWeight: 800 }}>This link is not valid</h1>
          <p>
            {state === "error"
              ? "We could not open the report card right now. Please check your internet and try again."
              : "Please check that you copied the whole link from the SMS, or ask the school to send it again."}
          </p>
        </div>
      </div>
    );
  if (state === "confirming")
    return (
      <div style={shell}>
        <div style={card}>
          <h1 style={{ fontSize: "1.3rem", fontWeight: 800 }}>Confirming your payment…</h1>
          <p>Please wait a moment. Do not close this page.</p>
        </div>
      </div>
    );
  if (state === "pay") {
    const price = Number(data?.price ?? 1);
    const rowStyle: CSSProperties = { display: "flex", justifyContent: "space-between", gap: 12, padding: "7px 0", borderBottom: "1px solid #e6ebf3", textAlign: "left" };
    const issued = data?.generated_at ? new Date(data.generated_at).toLocaleDateString("en-GB", { day: "2-digit", month: "long", year: "numeric" }) : null;
    return (
      <div style={shell}>
        <div style={{ ...card, background: "#fff", borderRadius: 16, boxShadow: "0 8px 28px rgba(16,32,63,.15)", marginTop: 24 }}>
          <h1 style={{ fontSize: "1.35rem", fontWeight: 800, margin: "0 0 4px" }}>Your child's report card is ready</h1>
          <p style={{ color: "#4a5b7a", marginTop: 0 }}>Pay GH₵{price.toFixed(2)} with Mobile Money to view and save the full report card as a PDF.</p>
          <div style={{ margin: "14px 0" }}>
            {data?.student_name && <div style={rowStyle}><span style={{ color: "#4a5b7a" }}>Learner</span><strong>{data.student_name}</strong></div>}
            {data?.class_name && <div style={rowStyle}><span style={{ color: "#4a5b7a" }}>Class</span><strong>{data.class_name}</strong></div>}
            {data?.school_name && <div style={rowStyle}><span style={{ color: "#4a5b7a" }}>School</span><strong style={{ textAlign: "right" }}>{data.school_name}</strong></div>}
            {data?.term_name && <div style={rowStyle}><span style={{ color: "#4a5b7a" }}>Term</span><strong>{[data.term_name, data.academic_year].filter(Boolean).join(", ")}</strong></div>}
            {issued && <div style={rowStyle}><span style={{ color: "#4a5b7a" }}>Issued</span><strong>{issued}</strong></div>}
          </div>
          {payMsg && <div style={{ background: "#fff6e0", border: "1px solid #d9a21b", borderRadius: 10, padding: 10, marginBottom: 10, fontSize: ".92rem" }}>{payMsg}</div>}
          <button
            onClick={startPayment}
            disabled={paying}
            style={{ width: "100%", background: "#1c6feb", color: "#fff", border: 0, borderRadius: 12, padding: "14px 18px", fontWeight: 800, fontSize: "1.05rem", opacity: paying ? 0.6 : 1 }}
          >
            {paying ? "Please wait…" : `Pay GH₵${price.toFixed(2)} to view full report`}
          </button>
          <button
            onClick={checkAgain}
            disabled={paying}
            style={{ marginTop: 10, background: "transparent", color: "#1c6feb", border: 0, fontWeight: 700, fontSize: ".95rem" }}
          >
            I have paid - check again
          </button>
          <p style={{ fontSize: ".8rem", color: "#7a88a6", marginTop: 12, marginBottom: 0 }}>
            Pay once. This report then opens any time from the same link, on any phone. Secure payment by Paystack (Mobile Money).
          </p>
        </div>
      </div>
    );
  }
  if (state === "locked")
    return (
      <div style={shell}>
        <div style={card}>
          <h1 style={{ fontSize: "1.4rem", fontWeight: 800 }}>Report card not released yet</h1>
          <p>
            {data?.student_name ? <strong>{data.student_name}</strong> : "This"}'s report card for {data?.term_name ?? "this term"}
            {data?.school_name ? ` at ${data.school_name}` : ""} has not been released by the school yet. Please contact the school.
          </p>
        </div>
      </div>
    );

  return (
    <div style={shell}>
      <div style={{ maxWidth: 860, margin: "0 auto", padding: "12px 8px 40px" }}>
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 8, padding: "6px 4px 12px" }}>
          <div>
            <div style={{ fontWeight: 800, fontSize: "1.1rem" }}>{data?.student_name}</div>
            <div style={{ fontSize: ".9rem", color: "#4a5b7a" }}>
              {data?.school_name} · {data?.term_name}
            </div>
          </div>
          <button
            onClick={savePdf}
            disabled={saving || pages.length === 0}
            style={{ background: "#1c6feb", color: "#fff", border: 0, borderRadius: 10, padding: "10px 18px", fontWeight: 700, fontSize: "1rem", opacity: saving || pages.length === 0 ? 0.6 : 1 }}
          >
            {saving ? "Preparing PDF…" : "Save as PDF"}
          </button>
        </div>
        {msg && <div style={{ background: "#fde8ea", border: "1px solid #c0182d", borderRadius: 10, padding: 10, marginBottom: 8 }}>{msg}</div>}

        <div style={{ width: PAGE_PX * scale, height: boxHeight, margin: "0 auto", overflow: "hidden" }}>
          <div ref={innerRef} style={{ width: PAGE_PX, transform: `scale(${scale})`, transformOrigin: "top left" }}>
            {snapshot && (
              <ReportPrintSurface snapshots={[snapshot]} settings={settings} onReady={onReady} className="actrs-report-print-area" />
            )}
          </div>
        </div>
        <p style={{ textAlign: "center", fontSize: ".8rem", color: "#4a5b7a", marginTop: 12 }}>
          Powered by EduLink GH. Scan the QR code on the card to check it is genuine.
        </p>
      </div>
    </div>
  );
}
