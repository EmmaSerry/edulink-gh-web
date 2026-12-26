import type { ReactNode } from "react";

/** Look shared by the two public EMIS forms (own colours, so it reads the same in day or night mode). */
export const EMIS_CSS = `
.em-page{min-height:100vh;background:linear-gradient(160deg,#eef4ff,#dde8ff 55%,#ece3ff);padding:18px 12px 70px;color:#10203f;font-family:"Segoe UI",Arial,sans-serif}
.em-wrap{max-width:960px;margin:0 auto}
.em-head{color:#0a1f44;margin-bottom:14px}
.em-head small{letter-spacing:.14em;font-weight:700;color:#1c4fb3}
.em-head h1{font-size:1.65rem;font-weight:800;margin:2px 0 4px}
.em-head p{margin:0;font-size:1.02rem;color:#33466b}
.em-card{background:#fff;border-radius:16px;padding:18px 18px 10px;margin-bottom:14px;box-shadow:0 10px 30px rgba(20,40,90,.18)}
.em-card h2{font-size:1.12rem;font-weight:800;color:#0a1f44;margin:0 0 6px;padding-bottom:5px;border-bottom:3px solid #f0a500;display:inline-block}
.em-hint{color:#33466b;font-size:.94rem;margin:6px 0 12px}
.em-card label{display:block;font-weight:700;font-size:.93rem;margin-bottom:3px;color:#10203f}
.em-card input,.em-card select,.em-card textarea{width:100%;border:1.5px solid #8aa0c8;border-radius:10px;padding:9px 11px;font-size:1rem;color:#10203f;background:#fff}
.em-card input:focus,.em-card select:focus{outline:3px solid rgba(28,111,235,.35);border-color:#1c6feb}
.em-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:12px 14px;margin-bottom:12px}
.em-req{color:#c0182d}
.em-btn{background:linear-gradient(120deg,#1c6feb,#7a3fd6);color:#fff;border:0;border-radius:12px;padding:12px 24px;font-size:1.05rem;font-weight:800;cursor:pointer}
.em-btn.alt{background:#e9eefb;color:#0a1f44;border:1.5px solid #8aa0c8}
.em-btn:disabled{opacity:.6;cursor:wait}
.em-err{background:#fde8ea;border:1.5px solid #c0182d;color:#7a0f1c;border-radius:12px;padding:12px 14px;margin-bottom:12px;font-weight:600}
.em-info{background:#eaf2fe;border:1.5px solid #8aa0c8;color:#0a1f44;border-radius:12px;padding:12px 14px;margin-bottom:12px;font-weight:600}
.em-ok{background:#fff;border-radius:16px;padding:26px;text-align:center;box-shadow:0 10px 30px rgba(0,0,0,.35)}
.em-tbl{width:100%;border-collapse:collapse;margin-bottom:12px}
.em-tbl th{font-size:.85rem;color:#33466b;text-align:left;padding:4px 6px}
.em-tbl td{padding:4px 6px;vertical-align:middle}
.em-tbl td.t,.em-tbl th.t{text-align:right;font-weight:800;color:#0a1f44;width:70px}
.em-tbl tr.sub td{background:#eaf2fe;font-weight:800;color:#0a1f44}
.em-tbl td:first-child{font-weight:700;width:120px}
.em-sticky{position:sticky;bottom:0;background:rgba(255,255,255,.96);padding:10px 14px;border-radius:14px;box-shadow:0 -6px 20px rgba(0,0,0,.25);display:flex;gap:12px;align-items:center;flex-wrap:wrap}
.em-pills{display:flex;flex-wrap:wrap;gap:8px;margin:6px 0 14px}
.em-pill{border:1.5px solid #8aa0c8;background:#fff;color:#0a1f44;border-radius:999px;padding:7px 14px;font-weight:800;cursor:pointer;font-size:.95rem}
.em-pill.on{background:linear-gradient(120deg,#1c6feb,#7a3fd6);color:#fff;border-color:transparent}
.em-pill.ok{border-color:#1a8f4c}.em-pill.bad{border-color:#c0182d}
.em-pill i{font-style:normal;margin-left:6px}
.em-age td.in{width:34%}
.em-warn{background:#fff4e0;border:1.5px solid #f0a500;color:#5a3a00;border-radius:12px;padding:10px 14px;margin:8px 0 12px;font-weight:600}
[data-bs-theme=dark] .em-page{background:linear-gradient(160deg,#04060c,#0b1330 55%,#170d38);color:#e6edff}
[data-bs-theme=dark] .em-head{color:#fff}
[data-bs-theme=dark] .em-head small{color:#9fc0ff}
[data-bs-theme=dark] .em-head p{color:#c9d8f5}
[data-bs-theme=dark] .em-card,[data-bs-theme=dark] .em-ok{background:#101830;box-shadow:0 10px 30px rgba(0,0,0,.55);border:1px solid rgba(255,255,255,.08);color:#e6edff}
[data-bs-theme=dark] .em-card h2,[data-bs-theme=dark] .em-ok h2{color:#fff}
[data-bs-theme=dark] .em-hint{color:#a9b8d8}
[data-bs-theme=dark] .em-card label{color:#dbe7ff}
[data-bs-theme=dark] .em-card input,[data-bs-theme=dark] .em-card select,[data-bs-theme=dark] .em-card textarea{background:#0a1124;color:#eef3ff;border-color:#3b4d78}
[data-bs-theme=dark] .em-card input::placeholder{color:#6f82ad}
[data-bs-theme=dark] .em-card input:focus,[data-bs-theme=dark] .em-card select:focus{outline-color:rgba(96,165,250,.45);border-color:#60a5fa}
[data-bs-theme=dark] .em-tbl th{color:#a9b8d8}
[data-bs-theme=dark] .em-tbl td.t,[data-bs-theme=dark] .em-tbl th.t{color:#fff}
[data-bs-theme=dark] .em-tbl tr.sub td{background:#18284d;color:#fff}
[data-bs-theme=dark] .em-info{background:#112347;border-color:#3b5a99;color:#dbe7ff}
[data-bs-theme=dark] .em-err{background:#3a1119;border-color:#e0525e;color:#ffd5da}
[data-bs-theme=dark] .em-warn{background:#3a2a08;border-color:#f0a500;color:#ffe2a6}
[data-bs-theme=dark] .em-btn.alt{background:#18284d;color:#e6edff;border-color:#3b5a99}
[data-bs-theme=dark] .em-pill{background:#0a1124;color:#e6edff;border-color:#3b4d78}
[data-bs-theme=dark] .em-pill.on{background:linear-gradient(120deg,#1c6feb,#7a3fd6);color:#fff}
[data-bs-theme=dark] .em-pill.ok{border-color:#2fb36d}[data-bs-theme=dark] .em-pill.bad{border-color:#e0525e}
[data-bs-theme=dark] .em-sticky span{color:#a9b8d8!important}
[data-bs-theme=dark] .em-sticky{background:rgba(10,17,36,.96);color:#dbe7ff;box-shadow:0 -6px 20px rgba(0,0,0,.6)}
@media(max-width:560px){.em-tbl td:first-child{width:70px}.em-tbl td.t,.em-tbl th.t{display:none}}
`;

export function Field({ label, required, children }: { label: string; required?: boolean; children: ReactNode }) {
  return (
    <div>
      <label>
        {label} {required && <span className="em-req">*</span>}
      </label>
      {children}
    </div>
  );
}

export function NumInput({ value, onChange, label }: { value: string | undefined; onChange: (v: string) => void; label: string }) {
  return <input inputMode="numeric" aria-label={label} placeholder="0" value={value ?? ""} onChange={(e) => onChange(e.target.value.replace(/[^0-9]/g, "").slice(0, 6))} />;
}

export function EmisShell({ title, sub, district, period, children }: { title: string; sub: string; district?: string; period?: string; children: ReactNode }) {
  return (
    <div className="em-page">
      <style>{EMIS_CSS}</style>
      <div className="em-wrap">
        <div className="em-head">
          <small>GHANA EDUCATION SERVICE · {(district ?? "").toUpperCase()}</small>
          <h1>{title}</h1>
          <p>
            {sub}
            {period ? ` · ${period}` : ""}
          </p>
        </div>
        {children}
      </div>
    </div>
  );
}

export const toInt = (s: string | undefined) => (s && /^[0-9]+$/.test(s) ? Number(s) : 0);
