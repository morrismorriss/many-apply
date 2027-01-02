import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";

/** A button that opens a small menu of choices. */
export function MenuButton({ label, items, className = "btn", title }: {
  label: ReactNode;
  items: { label: ReactNode; run: () => void; disabled?: boolean }[];
  className?: string;
  title?: string;
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<CSSProperties | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  // The menu is drawn over the whole window (not inside the drawer or panel the button is in),
  // so it's never cut off. It opens upward when there's more room above.
  useLayoutEffect(() => {
    if (!open) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- forget the old place, so the next open measures afresh
      setPos(null);
      return;
    }
    const place = () => {
      const btn = ref.current?.getBoundingClientRect();
      const menu = menuRef.current;
      if (!btn || !menu) return;
      const gap = 4;
      const margin = 8;
      const below = window.innerHeight - btn.bottom - gap - margin;
      const above = btn.top - gap - margin;
      const natural = Math.min(menu.scrollHeight, 360);
      const up = natural > below && above > below;
      const maxHeight = Math.max(120, Math.min(360, up ? above : below));
      const width = Math.max(menu.offsetWidth, 200);
      // Line the menu's right edge up with the button's, then keep it on screen.
      const left = Math.min(Math.max(margin, btn.right - width), window.innerWidth - width - margin);
      setPos({
        position: "fixed",
        left,
        maxHeight,
        ...(up ? { bottom: window.innerHeight - btn.top + gap } : { top: btn.bottom + gap }),
      });
    };
    place();
    // Follow the button while the page or drawer scrolls; close only once it's scrolled out of sight.
    const onScroll = (e: Event) => {
      if (menuRef.current?.contains(e.target as Node)) return;
      const btn = ref.current?.getBoundingClientRect();
      if (!btn || btn.bottom < 0 || btn.top > window.innerHeight) setOpen(false);
      else place();
    };
    window.addEventListener("resize", place);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [open, items.length]);

  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!ref.current?.contains(t) && !menuRef.current?.contains(t)) setOpen(false);
    };
    const k = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", h);
    document.addEventListener("keydown", k);
    return () => {
      document.removeEventListener("mousedown", h);
      document.removeEventListener("keydown", k);
    };
  }, [open]);

  return (
    <div ref={ref} style={{ position: "relative", display: "inline-block" }}>
      <button className={className} title={title} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        {label}
      </button>
      {open &&
        createPortal(
          <div ref={menuRef} className="menu" role="menu" style={pos ?? { position: "fixed", top: -9999, left: -9999 }}>
            {items.length === 0 && <div className="muted small" style={{ padding: 8 }}>Nothing here yet</div>}
            {items.map((it, i) => (
              <button
                key={i}
                role="menuitem"
                disabled={it.disabled}
                onClick={() => {
                  setOpen(false);
                  it.run();
                }}
              >
                {it.label}
              </button>
            ))}
          </div>,
          document.body,
        )}
    </div>
  );
}
