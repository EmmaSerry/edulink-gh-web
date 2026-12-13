import { useMemo } from "react";
import { qrToDataUrl } from "@/lib/qrcode";

/**
 * "Scan to verify" stamp printed near the signatures on every report card. The QR holds the public
 * verification address of this exact report (see verify_report in the database); the short reference is
 * printed beside it for anyone who cannot scan. The QR is drawn as a picture so it prints, exports to PDF
 * and is read by phone cameras like any other QR.
 */
export function VerifyQr({ verification }: { verification?: { url: string; code: string } }) {
  const src = useMemo(() => {
    if (!verification?.url) return null;
    try {
      return qrToDataUrl(verification.url, 6);
    } catch {
      return null;
    }
  }, [verification?.url]);
  if (!verification || !src) return null;
  const ref = verification.code.toUpperCase().replace(/(.{4})(?=.)/g, "$1-");
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: 10,
        marginTop: 10,
        padding: "5px 10px 5px 6px",
        border: "1px solid #cfd7e1",
        borderRadius: 10,
        background: "#f7f9fc",
        width: "fit-content",
      }}
    >
      <img src={src} alt="Verification QR code" style={{ width: 64, height: 64, display: "block", imageRendering: "pixelated" }} />
      <div style={{ fontSize: "0.72em", lineHeight: 1.35, color: "#3d4652" }}>
        <div style={{ fontWeight: 800, letterSpacing: "0.05em", textTransform: "uppercase", color: "var(--report-primary, #1f3864)" }}>
          Scan to verify this report card
        </div>
        <div>Official EduLink GH record</div>
        <div style={{ fontWeight: 700 }}>Ref: {ref}</div>
      </div>
    </div>
  );
}
