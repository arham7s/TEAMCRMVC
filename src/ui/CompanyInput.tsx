import { useMemo, useRef, useState, type KeyboardEvent } from "react";
import type { Company } from "../domain/types";
import { matchScore, normName } from "../lib/text";
import { CompanyAvatar } from "./primitives";
import { Icon } from "./Icon";

/**
 * Company autocomplete. Typing matches known companies (name, founder, sector).
 * Picking one hands back the Company so the caller can prefill sector/founder.
 * Unknown names are allowed and become new companies on save.
 */
export function CompanyInput({ id, value, onChange, companies, recent, autoFocus, invalid, placeholder = "Search or add a company", onEnter }: {
  id?: string;
  value: string;
  onChange: (name: string, picked?: Company) => void;
  companies: Company[];
  recent: Company[];
  autoFocus?: boolean;
  invalid?: boolean;
  placeholder?: string;
  onEnter?: (e: KeyboardEvent<HTMLInputElement>) => void;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  const matches = useMemo(() => {
    const q = value.trim();
    if (!q) return [];
    return companies
      .map((c) => ({ c, s: Math.max(matchScore(c.name, q), matchScore(c.founder ?? "", q) * 0.5) }))
      .filter((x) => x.s > 0).sort((a, b) => b.s - a.s || a.c.name.localeCompare(b.c.name)).slice(0, 7).map((x) => x.c);
  }, [value, companies]);
  const exact = companies.find((c) => normName(c.name) === normName(value));
  const showNew = value.trim() && !exact;
  const items: ({ kind: "co"; c: Company } | { kind: "new" })[] = [...matches.map((c) => ({ kind: "co" as const, c })), ...(showNew ? [{ kind: "new" as const }] : [])];

  const pick = (i: number) => {
    const it = items[i];
    if (!it) return;
    if (it.kind === "co") onChange(it.c.name, it.c);
    else onChange(value.trim());
    setOpen(false);
  };

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (open && items.length && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      e.preventDefault();
      setActive((a) => (a + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length);
      return;
    }
    if (e.key === "Enter" && open && items.length && value.trim() && !(e.metaKey || e.ctrlKey)) {
      const it = items[active];
      // If the highlighted suggestion is already what is typed, let Enter submit the form.
      if (!(it?.kind === "co" && normName(it.c.name) === normName(value)) && !(it?.kind === "new")) {
        e.preventDefault();
        pick(active);
        return;
      }
      setOpen(false);
    }
    if (e.key === "Tab" && open && matches.length && value.trim() && !exact) { pick(active); }
    if (e.key === "Escape" && open) { e.stopPropagation(); setOpen(false); return; }
    if (e.key === "Enter") onEnter?.(e);
  };

  const showRecent = !value.trim() && recent.length > 0;

  return (
    <div className="stack sm">
      <div className="ac">
        <input
          ref={input} id={id} className={`input ${invalid ? "invalid" : ""}`} value={value} autoFocus={autoFocus}
          placeholder={placeholder} autoComplete="off" spellCheck={false}
          onChange={(e) => { onChange(e.target.value); setOpen(true); setActive(0); }}
          onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 120)} onKeyDown={onKey}
          role="combobox" aria-expanded={open && items.length > 0} aria-autocomplete="list"
        />
        {open && items.length > 0 && (
          <div className="ac-list" role="listbox">
            {items.map((it, i) => it.kind === "co" ? (
              <button type="button" key={it.c.id} className={`ac-item ${i === active ? "active" : ""}`} role="option" aria-selected={i === active}
                onMouseDown={(e) => { e.preventDefault(); pick(i); }} onMouseEnter={() => setActive(i)}>
                <CompanyAvatar name={it.c.name} size="sm" />
                <span style={{ minWidth: 0 }}>
                  <div className="t">{it.c.name}</div>
                  <div className="s">{[it.c.sector, it.c.founder].filter(Boolean).join(" · ") || "Existing company"}</div>
                </span>
              </button>
            ) : (
              <button type="button" key="new" className={`ac-item ${i === active ? "active" : ""}`} role="option" aria-selected={i === active}
                onMouseDown={(e) => { e.preventDefault(); pick(i); }} onMouseEnter={() => setActive(i)}>
                <span className="avatar sm" style={{ background: "var(--brand-soft)", color: "var(--brand)" }}><Icon name="plus" size={14} /></span>
                <span className="ac-new">Add “{value.trim()}” as a new company</span>
              </button>
            ))}
          </div>
        )}
      </div>
      {showRecent && (
        <div className="recent-chips">
          <span className="faint" style={{ fontSize: 12 }}>Recent:</span>
          {recent.slice(0, 6).map((c) => (
            <button type="button" key={c.id} className="recent-chip" onClick={() => { onChange(c.name, c); input.current?.focus(); }}>
              <CompanyAvatar name={c.name} size="sm" />{c.name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
