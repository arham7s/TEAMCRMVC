import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { Option, Tone } from "../domain/options";
import { Icon } from "./Icon";
import { hashString, initials } from "../lib/text";
import type { EntryKind } from "../domain/types";

export function Field({ label, optional, error, children, className, htmlFor }: {
  label: string; optional?: boolean; error?: string; children: ReactNode; className?: string; htmlFor?: string;
}) {
  return (
    <div className={`field ${className ?? ""}`}>
      <label htmlFor={htmlFor}>{label}{optional && <span className="opt"> — optional</span>}</label>
      {children}
      {error && <span className="err" role="alert">{error}</span>}
    </div>
  );
}

/** One-tap single select rendered as chips. Clicking the active chip clears it when `clearable`. */
export function ChipGroup<T extends string>({ options, value, onChange, clearable, toned, label }: {
  options: Option<T>[]; value?: T; onChange: (v: T | undefined) => void; clearable?: boolean; toned?: boolean; label?: string;
}) {
  return (
    <div className="chips" role="radiogroup" aria-label={label}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button key={o.value} type="button" role="radio" aria-checked={on}
            className={`chip ${on ? "on" : ""} ${on && toned ? o.tone ?? "" : ""}`}
            onClick={() => onChange(on && clearable ? undefined : o.value)}>
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export function Segmented<T extends string>({ options, value, onChange }: { options: { value: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="seg" role="tablist">
      {options.map((o) => (
        <button key={o.value} type="button" role="tab" aria-selected={o.value === value} className={o.value === value ? "on" : ""} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Pill({ tone = "neutral", children, plain }: { tone?: Tone; children: ReactNode; plain?: boolean }) {
  return <span className={`pill ${tone} ${plain ? "plain" : ""}`}>{children}</span>;
}

export function EmptyState({ icon = "info", title, children, action }: { icon?: string; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      <div className="empty-icon"><Icon name={icon} size={18} /></div>
      <h3>{title}</h3>
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}

export function useEscape(handler: () => void, active = true) {
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => {
    if (!active) return;
    const fn = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); ref.current(); } };
    window.addEventListener("keydown", fn);
    return () => window.removeEventListener("keydown", fn);
  }, [active]);
}

export function Modal({ title, onClose, children, footer, wide }: { title: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  useEscape(onClose);
  return (
    <div className="overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`dialog ${wide ? "wide" : ""}`} role="dialog" aria-modal="true">
        <div className="dialog-head"><h2>{title}</h2><button className="icon-btn" onClick={onClose} aria-label="Close"><Icon name="x" /></button></div>
        <div className="dialog-body">{children}</div>
        {footer && <div className="dialog-foot">{footer}</div>}
      </div>
    </div>
  );
}

export function Drawer({ title, sub, onClose, children }: { title: ReactNode; sub?: ReactNode; onClose: () => void; children: ReactNode }) {
  useEscape(onClose);
  return (
    <div className="overlay right" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <aside className="drawer" role="dialog" aria-modal="true">
        <div className="drawer-head">
          <div><h2>{title}</h2>{sub && <div className="muted" style={{ fontSize: 13, marginTop: 2 }}>{sub}</div>}</div>
          <button className="icon-btn" onClick={onClose} aria-label="Close"><Icon name="x" /></button>
        </div>
        <div className="drawer-body">{children}</div>
      </aside>
    </div>
  );
}

/** Kebab menu with Edit / Duplicate / Delete style actions. */
export function RowMenu({ items }: { items: { label: string; icon: string; onClick: () => void; danger?: boolean }[] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const fn = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", fn);
    return () => document.removeEventListener("mousedown", fn);
  }, [open]);
  useEscape(() => setOpen(false), open);
  return (
    <div ref={ref} style={{ position: "relative" }}>
      <button className="icon-btn" aria-label="More actions" aria-expanded={open} onClick={() => setOpen((o) => !o)}><Icon name="more" /></button>
      {open && (
        <div className="menu" role="menu">
          {items.map((it) => (
            <button key={it.label} role="menuitem" className={it.danger ? "danger" : ""} onClick={() => { setOpen(false); it.onClick(); }}>
              <Icon name={it.icon} size={15} /> {it.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function CompanyAvatar({ name, size }: { name: string; size?: "sm" | "lg" }) {
  const shade = hashString(name.toLowerCase()) % 5;
  return <span className={`avatar av-${shade} ${size ?? ""}`} aria-hidden="true">{initials(name)}</span>;
}

export const KIND_ICON: Record<EntryKind | "followup" | "quick", string> = {
  calls: "calls", ics: "ics", outreach: "outreach", preIc: "preIc", postIc: "postIc", other: "other", followup: "flag", quick: "quick",
};

export function KindDot({ kind }: { kind: string }) {
  return <span className={`kind-dot k-${kind}`} aria-hidden="true" />;
}

export function Check({ on, onClick, label }: { on: boolean; onClick: () => void; label: string }) {
  return (
    <button type="button" className={`check ${on ? "on" : ""}`} onClick={onClick} aria-label={label} aria-pressed={on}>
      <Icon name="check" size={13} />
    </button>
  );
}

export function Skeleton({ h = 16, w = "100%", style }: { h?: number; w?: number | string; style?: CSSProperties }) {
  return <div className="skeleton" style={{ height: h, width: w, ...style }} />;
}
