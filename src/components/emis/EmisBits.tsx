import { useEffect, useState, type ReactNode } from "react";
import "@/styles/emis-fx.css";

const reduceMotion = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** Number that counts up from zero when it appears. */
export function CountUp({ value, decimals = 0, duration = 1200, suffix = "" }: { value: number; decimals?: number; duration?: number; suffix?: string }) {
  const [v, setV] = useState(reduceMotion() ? value : 0);
  useEffect(() => {
    if (reduceMotion()) { setV(value); return; }
    let raf = 0;
    const t0 = performance.now();
    const tick = (t: number) => {
      const p = Math.min(1, (t - t0) / duration);
      setV(value * (1 - Math.pow(1 - p, 3)));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, duration]);
  return <>{v.toLocaleString(undefined, { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}{suffix}</>;
}

/** Glowing ring gauge that fills up. value is 0-100. */
export function Ring({ value, size = 120, stroke = 11, color = "#22d3ee", label, sub }: { value: number; size?: number; stroke?: number; color?: string; label?: ReactNode; sub?: string }) {
  const [on, setOn] = useState(false);
  useEffect(() => { const id = requestAnimationFrame(() => setOn(true)); return () => cancelAnimationFrame(id); }, []);
  const r = (size - stroke) / 2, c = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(100, value));
  return (
    <div className="emis-ring" style={{ width: size, height: size, color }}>
      <svg width={size} height={size}>
        <circle className="trk" cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} />
        <circle className="val" cx={size / 2} cy={size / 2} r={r} fill="none" stroke="currentColor" strokeWidth={stroke} strokeLinecap="round" strokeDasharray={c} strokeDashoffset={on ? c * (1 - pct / 100) : c} />
      </svg>
      <div className="mid" style={{ color: "inherit" }}>
        <div className="fw-bold" style={{ fontSize: size / 4.6, color: "var(--actrs-text, inherit)" }}>{label ?? <CountUp value={pct} decimals={1} suffix="%" />}</div>
        {sub && <div style={{ fontSize: size / 10.5, opacity: 0.7, color: "var(--actrs-text, inherit)" }}>{sub}</div>}
      </div>
    </div>
  );
}

/** Bar that grows from the left. */
export function Bar({ value, max, color = "linear-gradient(90deg,#22d3ee,#8b5cf6)" }: { value: number; max: number; color?: string }) {
  const [on, setOn] = useState(false);
  useEffect(() => { const id = requestAnimationFrame(() => setOn(true)); return () => cancelAnimationFrame(id); }, []);
  const w = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  return <div className="emis-bar" style={{ minWidth: 70 }}><i style={{ width: on ? `${w}%` : 0, background: color.startsWith("#") ? `linear-gradient(90deg, ${color}, ${color})` : color }} /></div>;
}

export function Kpi({ label, value, sub, tone, decimals, suffix, i = 0 }: { label: string; value: ReactNode | number; sub?: string; tone?: "good" | "warn" | "bad"; decimals?: number; suffix?: string; i?: number }) {
  const c = tone === "good" ? "#2fb36d" : tone === "warn" ? "#e0a100" : tone === "bad" ? "#e0525e" : "inherit";
  return (
    <div className="actrs-card p-3 h-100 emis-in" style={{ ["--i" as string]: i }}>
      <div className="emis-stat-label">{label}</div>
      <div className="emis-stat" style={{ color: c }}>{typeof value === "number" ? <CountUp value={value} decimals={decimals} suffix={suffix} /> : value}</div>
      {sub && <div className="small text-muted">{sub}</div>}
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

export function Section({ title, children, right, i = 0 }: { title: string; children: ReactNode; right?: ReactNode; i?: number }) {
  return (
    <div className="actrs-card p-3 mb-3 emis-in" style={{ ["--i" as string]: i }}>
      <div className="d-flex align-items-center justify-content-between mb-2 gap-2 flex-wrap">
        <h2 className="h6 mb-0">{title}</h2>
        {right}
      </div>
      {children}
    </div>
  );
}
