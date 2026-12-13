import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useParams } from "react-router-dom";
import { rest } from "@/lib/supabaseClient";
import { withVerification } from "@/lib/reportVerify";
import { generatePdfFromPages, sanitizeFileNamePart, downloadBlob } from "@services/cloud/PdfService";
import { ReportPrintSurface } from "@reporting/ReportPrintSurface";
import type { ReportSnapshot } from "@reporting/ReportSnapshot.types";
import type { TemplateSettings } from "@models/TemplateSettings";
import { DEFAULT_TEMPLATE_SETTINGS } from "@models/TemplateSettings";

/**
 * Public page opened from the link a school sends to parents by SMS: /r/<link>.
 * No sign-in. Shows the learner's report card exactly as the school printed it (with the QR code),
 * and lets the parent save it as a PDF. Works only once the school has released the report.
 */

interface SharedReport {
  ok: boolean;
  error?: "not_found" | "locked";
  snapshot?: ReportSnapshot;
  settings?: Record<string, unknown> | null;
  verify_code?: string;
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
  const [state, setState] = useState<"loading" | "ok" | "locked" | "missing" | "error">("loading");
  const [data, setData] = useState<SharedReport | null>(null);
  const [pages, setPages] = useState<HTMLElement[]>([]);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [scale, setScale] = useState(1);
  const [boxHeight, setBoxHeight] = useState<number | undefined>(undefined);
  const innerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    rest
      .rpc<SharedReport>("get_shared_report", { p_token: token })
      .then((r) => {
        if (cancelled) return;
        setData(r);
        setState(r.ok ? "ok" : r.error === "locked" ? "locked" : "missing");
      })
      .catch(() => !cancelled && setState("error"));
    return () => {
      cancelled = true;
    };
  }, [token]);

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
    () => (data?.snapshot ? withVerification(data.snapshot, data.verify_code) : null),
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
