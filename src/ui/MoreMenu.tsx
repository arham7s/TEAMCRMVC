import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "./Icon";

export type MenuItem = { label: string; icon?: string; onClick: () => void; danger?: boolean; disabled?: boolean; hint?: string } | { section: string };

/**
 * CHANGED: "⋯" button with a small menu, rendered on <body> so blurred/sticky bars, cards and tables can't clip or offset it.
 * Closes on outside click, Escape or picking an item.
 */
export function MoreMenu({ items, label = "More actions" }: { items: MenuItem[]; label?: string }) {
  const [pos, setPos] = useState<{ top: number; left: number; up: boolean } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const open = () => {
    const r = btn.current!.getBoundingClientRect();
    const w = 220, h = Math.min(420, items.length * 36 + 12);
    const up = r.bottom + h > window.innerHeight - 8 && r.top > h;
    setPos({ top: up ? r.top - h - 4 : r.bottom + 4, left: Math.max(8, Math.min(r.right - w, window.innerWidth - w - 8)), up });
  };
  // CHANGED: after it renders, nudge the menu so it's fully on screen (real height can exceed the estimate).
  useLayoutEffect(() => {
    if (!pos || !menu.current) return;
    const m = menu.current.getBoundingClientRect(), r = btn.current?.getBoundingClientRect();
    if (m.bottom <= window.innerHeight - 8) return;
    const top = r && r.top - m.height - 4 >= 8 ? r.top - m.height - 4 : Math.max(8, window.innerHeight - m.height - 8);
    if (Math.abs(top - pos.top) > 1) setPos({ ...pos, top, up: true });
  }, [pos]);
  useEffect(() => {
    if (!pos) return;
    const close = (e: Event) => { if (e.type === "keydown" && (e as KeyboardEvent).key !== "Escape") return; if (e.type === "mousedown" && (menu.current?.contains(e.target as Node) || btn.current?.contains(e.target as Node))) return; setPos(null); };
    // CHANGED: scrolling no longer kills the menu — ignore scrolls inside it, follow the button otherwise, close only if the button leaves the screen.
    const scroll = (e: Event) => {
      if (menu.current?.contains(e.target as Node)) return;
      const r = btn.current?.getBoundingClientRect();
      if (!r || r.bottom < 0 || r.top > window.innerHeight) { setPos(null); return; }
      setPos(p => p && { ...p, top: p.up ? r.top - (menu.current?.offsetHeight ?? 0) - 4 : r.bottom + 4 });
    };
    document.addEventListener("mousedown", close); document.addEventListener("keydown", close); window.addEventListener("scroll", scroll, true);
    menu.current?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", close); window.removeEventListener("scroll", scroll, true); };
  }, [pos]);
  return (
    <>
      <button ref={btn} type="button" className="icon-btn more-btn" aria-label={label} aria-haspopup="menu" aria-expanded={!!pos} title={label} onClick={(e) => { e.stopPropagation(); pos ? setPos(null) : open(); }}><Icon name="more" size={16} /></button>
      {pos && createPortal(
        <div ref={menu} className="more-menu" role="menu" style={{ top: pos.top, left: pos.left }} onKeyDown={(e) => {
          const list = Array.from(menu.current!.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"));
          const i = list.indexOf(document.activeElement as HTMLButtonElement);
          if (e.key === "ArrowDown") { e.preventDefault(); list[(i + 1) % list.length]?.focus(); }
          if (e.key === "ArrowUp") { e.preventDefault(); list[(i - 1 + list.length) % list.length]?.focus(); }
        }}>
          {items.map((it, i) => "section" in it
            ? <div key={i} className="more-section">{it.section}</div>
            : <button key={i} type="button" role="menuitem" className={`more-item ${it.danger ? "danger" : ""}`} disabled={it.disabled} onClick={(e) => { e.stopPropagation(); setPos(null); it.onClick(); }}>
                {it.icon && <Icon name={it.icon} size={14} />}<span>{it.label}</span>{it.hint && <span className="more-hint">{it.hint}</span>}
              </button>)}
        </div>, document.body,
      )}
    </>
  );
}
