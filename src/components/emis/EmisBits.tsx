import type { ReactNode } from "react";

export function Kpi({ label, value, sub, tone }: { label: string; value: ReactNode; sub?: string; tone?: "good" | "warn" | "bad" }) {
  const c = tone === "good" ? "#2fb36d" : tone === "warn" ? "#e0a100" : tone === "bad" ? "#e0525e" : "inherit";
  return (
    <div className="actrs-card p-3 h-100">
      <div className="small text-muted">{label}</div>
      <div className="fs-3 fw-bold" style={{ color: c }}>{value}</div>
      {sub && <div className="small text-muted">{sub}</div>}
    </div>
  );
}

export function Bar({ value, max, color = "#22d3ee" }: { value: number; max: number; color?: string }) {
  const w = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  return (
    <div style={{ background: "rgba(128,128,128,.22)", borderRadius: 5, height: 9, minWidth: 70 }}>
      <div style={{ width: `${w}%`, height: 9, borderRadius: 5, background: color }} />
    </div>
  );
}

/** Horizontal bar list: label | bar | number */
export function BarList({ rows, color }: { rows: { label: string; value: number; note?: string }[]; color?: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <div className="d-grid gap-2">
      {rows.map((r) => (
        <div key={r.label} className="d-flex align-items-center gap-2">
          <div style={{ width: "42%" }} className="small text-truncate" title={r.label}>{r.label}</div>
          <div className="flex-grow-1"><Bar value={r.value} max={max} color={color} /></div>
          <div className="small fw-semibold text-end" style={{ width: 70 }}>{r.value.toLocaleString()}{r.note ? ` ${r.note}` : ""}</div>
        </div>
      ))}
    </div>
  );
}

export function Section({ title, children, right }: { title: string; children: ReactNode; right?: ReactNode }) {
  return (
    <div className="actrs-card p-3 mb-3">
      <div className="d-flex align-items-center justify-content-between mb-2 gap-2 flex-wrap">
        <h2 className="h6 mb-0">{title}</h2>
        {right}
      </div>
      {children}
    </div>
  );
}
