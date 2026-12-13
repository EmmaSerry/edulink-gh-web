import { useEffect, useState, type CSSProperties } from "react";
import { useParams } from "react-router-dom";
import { rest } from "@/lib/supabaseClient";

/**
 * Public page opened by scanning the QR code on a report card: /verify/<code>.
 * Confirms the card is a genuine EduLink GH report and shows the main details so they can be
 * compared with the paper in hand. It never shows phone numbers or addresses.
 */

interface Verified {
  ok: boolean;
  released?: boolean;
  share_token?: string | null;
  price?: number;
  student_name?: string;
  class_name?: string;
  school_name?: string;
  term_name?: string;
  academic_year?: string;
  generated_at?: string;
  version?: number;
  is_kg?: boolean;
  total?: string | null;
  average?: string | null;
  grade?: string | null;
  position?: string | null;
}

export function VerifyReportPage() {
  const { code = "" } = useParams();
  const [state, setState] = useState<"loading" | "valid" | "invalid" | "error">("loading");
  const [d, setD] = useState<Verified | null>(null);

  useEffect(() => {
    let cancelled = false;
    rest
      .rpc<Verified>("verify_report", { p_code: code })
      .then((r) => {
        if (cancelled) return;
        setD(r);
        setState(r.ok ? "valid" : "invalid");
      })
      .catch(() => !cancelled && setState("error"));
    return () => {
      cancelled = true;
    };
  }, [code]);

  const shell: CSSProperties = { minHeight: "100vh", background: "#eef2f7", fontFamily: '"Segoe UI", Arial, sans-serif', color: "#10203f", padding: "24px 14px" };
  const card: CSSProperties = { maxWidth: 520, margin: "0 auto", background: "#fff", borderRadius: 16, padding: "24px 22px", boxShadow: "0 8px 28px rgba(16,32,63,.15)" };
  const row = (label: string, value?: string | null) =>
    value ? (
      <div style={{ display: "flex", justifyContent: "space-between", gap: 12, padding: "7px 0", borderBottom: "1px solid #e6ebf3" }}>
        <span style={{ color: "#4a5b7a" }}>{label}</span>
        <strong style={{ textAlign: "right" }}>{value}</strong>
      </div>
    ) : null;

  return (
    <div style={shell}>
      <div style={card}>
        {state === "loading" && <p style={{ textAlign: "center" }}>Checking…</p>}
        {state === "error" && (
          <p style={{ textAlign: "center" }}>We could not check this report card right now. Please check your internet and scan again.</p>
        )}
        {state === "invalid" && (
          <div style={{ textAlign: "center" }}>
            <div style={{ fontSize: "3rem", color: "#c0182d" }}>✕</div>
            <h1 style={{ fontSize: "1.4rem", fontWeight: 800 }}>Not recognised</h1>
            <p>This code does not match any EduLink GH report card. The card may be fake or the code was copied wrongly. Please contact the school.</p>
          </div>
        )}
        {state === "valid" && d && (
          <>
            <div style={{ textAlign: "center", marginBottom: 10 }}>
              <div style={{ fontSize: "3rem", color: d.released ? "#1f9a5b" : "#d9a21b" }}>{d.released ? "✓" : "!"}</div>
              <h1 style={{ fontSize: "1.4rem", fontWeight: 800, margin: 0 }}>
                {d.released ? "Genuine report card" : "Report exists but is not released"}
              </h1>
              <p style={{ color: "#4a5b7a", margin: "4px 0 0" }}>
                {d.released
                  ? "This report card is an official record in EduLink GH."
                  : "The school has not released this report yet, so a printed copy should not exist."}
              </p>
            </div>
            {row("Learner", d.student_name)}
            {row("Class", d.class_name)}
            {row("School", d.school_name)}
            {row("Term", [d.term_name, d.academic_year].filter(Boolean).join(", "))}
            {!d.is_kg && row("Overall total", d.total)}
            {!d.is_kg && row("Average", d.average)}
            {!d.is_kg && row("Grade", d.grade)}
            {!d.is_kg && row("Position", d.position)}
            {row("Issued", d.generated_at ? new Date(d.generated_at).toLocaleDateString("en-GB", { day: "2-digit", month: "long", year: "numeric" }) : null)}
            {d.released && d.share_token && (
              <a
                href={`/r/${d.share_token}`}
                style={{ display: "block", textAlign: "center", marginTop: 16, background: "#1c6feb", color: "#fff", borderRadius: 12, padding: "13px 16px", fontWeight: 800, fontSize: "1rem", textDecoration: "none" }}
              >
                View full report (pay GH₵{Number(d.price ?? 1).toFixed(2)})
              </a>
            )}
            <p style={{ fontSize: ".85rem", color: "#4a5b7a", marginTop: 14, marginBottom: 0 }}>
              Compare these details with the printed card. If anything is different, the card has been altered.
            </p>
          </>
        )}
        <p style={{ textAlign: "center", fontSize: ".8rem", color: "#7a88a6", marginTop: 18, marginBottom: 0 }}>EduLink GH</p>
      </div>
    </div>
  );
}
