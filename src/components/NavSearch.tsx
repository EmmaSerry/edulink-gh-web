import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";

interface Hit { label: string; href: string; icon: string }

/** Search button that expands into a field ("search expand") and jumps to
 *  any page in the side menu. Press "/" or Ctrl+K to open it from anywhere. */
export function NavSearch() {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [hi, setHi] = useState(0);
  const [pages, setPages] = useState<Hit[]>([]);
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);

  const close = () => { setOpen(false); setQ(""); setHi(0); };

  useEffect(() => {
    if (!open) return;
    // read the pages straight from the side menu so the two never disagree
    const links = Array.from(document.querySelectorAll<HTMLAnchorElement>(".actrs-sidebar a.nav-link[href]"));
    setPages(links.map((a) => ({
      label: (a.textContent || "").trim(),
      href: a.getAttribute("href") || "/",
      icon: Array.from(a.querySelector("i")?.classList ?? []).find((c) => c.startsWith("bi-")) || "bi-arrow-right",
    })).filter((p) => p.label));
    input.current?.focus();
    const down = (e: PointerEvent) => { if (box.current && !box.current.contains(e.target as Node)) close(); };
    document.addEventListener("pointerdown", down);
    return () => document.removeEventListener("pointerdown", down);
  }, [open]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement)?.tagName) || (e.target as HTMLElement)?.isContentEditable;
      if ((e.key === "/" && !typing) || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k")) {
        e.preventDefault();
        setOpen(true);
      }
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, []);

  const hits = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (s ? pages.filter((p) => p.label.toLowerCase().includes(s)) : pages).slice(0, 8);
  }, [q, pages]);

  const go = (h?: Hit) => { if (h) { navigate(h.href); close(); } };

  return (
    <div ref={box} className={`fx-search ${open ? "is-open" : ""}`}>
      <button type="button" className="fx-search-btn fx-plain" aria-label="Search pages" title="Search pages ( / )" onClick={() => (open ? close() : setOpen(true))}>
        <i className="bi bi-search" />
      </button>
      <input
        ref={input}
        className="fx-search-input"
        placeholder="Go to a page…"
        value={q}
        tabIndex={open ? 0 : -1}
        onChange={(e) => { setQ(e.target.value); setHi(0); }}
        onKeyDown={(e) => {
          if (e.key === "Escape") close();
          else if (e.key === "ArrowDown") { e.preventDefault(); setHi((h) => Math.min(h + 1, hits.length - 1)); }
          else if (e.key === "ArrowUp") { e.preventDefault(); setHi((h) => Math.max(h - 1, 0)); }
          else if (e.key === "Enter") go(hits[hi]);
        }}
      />
      {open && (
        <div className="dropdown-menu show fx-pop fx-search-results" style={{ ["--ox" as string]: "20px", ["--oy" as string]: "0px" }}>
          {hits.length === 0 ? (
            <div className="px-3 py-2 small text-muted">No page matches “{q}”.</div>
          ) : (
            hits.map((h, i) => (
              <button type="button" key={h.href} className={`dropdown-item d-flex align-items-center gap-2 ${i === hi ? "active" : ""}`}
                onMouseEnter={() => setHi(i)} onClick={() => go(h)}>
                <i className={`bi ${h.icon}`} /> {h.label}
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}
