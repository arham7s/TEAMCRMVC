import { useState } from "react";
import { EVAL_SECTIONS, EVAL_VERDICTS, type Evaluation } from "../domain/evaluation";
import { Icon } from "../ui/Icon";

/**
 * Read view of an evaluation sheet: the numbers people look for first, the answers by
 * section (empty fields hidden), and what is still to ask — copyable as founder questions.
 */
const KEY_FACTS: { k: string; label: string }[] = [
  { k: "roundSize", label: "Raising" }, { k: "roundValuation", label: "Valuation" }, { k: "lastFyRevenue", label: "Last FY revenue" },
  { k: "mrr", label: "Recent months" }, { k: "burn", label: "Burn" }, { k: "runway", label: "Runway" },
  { k: "teamSize", label: "Team" }, { k: "location", label: "Based in" },
];

export function EvalSummaryView({ e, onEdit }: { e: Evaluation; onEdit: (fieldKey?: string) => void }) {
  const [copied, setCopied] = useState(false);
  const v = (k: string) => (e.values?.[k] ?? "").trim();
  const facts = KEY_FACTS.filter((f) => v(f.k));
  const missing = EVAL_SECTIONS.flatMap((s) => s.fields.filter((f) => !v(f.k)).map((f) => ({ ...f, section: s.title })));
  const verdict = EVAL_VERDICTS.find((x) => x.value === e.verdict);
  const copyQs = async () => {
    const text = `Questions for ${e.companyName}:\n` + missing.map((f, i) => `${i + 1}. ${f.label}?`).join("\n");
    try { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* ignore */ }
  };
  return (
    <div className="evs">
      <div className="card evs-top">
        <div className="evs-head"><h2>{e.companyName}</h2>{verdict && <span className={`evs-verdict v-${verdict.value}`}>{verdict.label}</span>}</div>
        {facts.length ? (
          <div className="evs-facts">{facts.map((f) => <div key={f.k} className="evs-fact"><span>{f.label}</span><b>{v(f.k)}</b></div>)}</div>
        ) : <p className="faint">No key numbers yet (round size, valuation, revenue, runway).</p>}
        {(e.nextSteps || e.scratch) && (
          <div className="evs-notes">
            {e.nextSteps && <div><span className="field-label">Next steps</span><p>{e.nextSteps}</p></div>}
            {e.scratch && <div><span className="field-label">Call notes</span><p>{e.scratch}</p></div>}
          </div>
        )}
      </div>
      <div className="evs-grid">
        {EVAL_SECTIONS.map((s) => {
          const filled = s.fields.filter((f) => v(f.k));
          if (!filled.length) return null;
          return (
            <section key={s.id} className="card evs-sec">
              <h3><Icon name={s.icon} size={14} />{s.title}<span className="faint num">{filled.length}/{s.fields.length}</span></h3>
              {filled.map((f) => (
                <div key={f.k} className="evs-row">
                  <button className="linklike evs-label" onClick={() => onEdit(f.k)} title="Edit">{f.label}</button>
                  <div className="evs-val">{v(f.k)}</div>
                  {(e.notes?.[f.k] ?? "").trim() && <div className="evs-note">{e.notes[f.k]}</div>}
                </div>
              ))}
            </section>
          );
        })}
      </div>
      {missing.length > 0 && (
        <section className="card evs-missing">
          <div className="row" style={{ justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
            <h3>Still to ask <span className="faint num">{missing.length}</span></h3>
            <div className="row" style={{ gap: 6 }}>
              <button className="btn sm" onClick={() => void copyQs()}><Icon name={copied ? "check" : "copy"} size={13} />{copied ? "Copied" : "Copy as questions"}</button>
              <button className="btn sm" onClick={() => onEdit()}>Go back to typing</button>
            </div>
          </div>
          <div className="evs-chips">{missing.map((f) => <button key={f.k} className="chip" onClick={() => onEdit(f.k)} title={f.section}>{f.label}</button>)}</div>
        </section>
      )}
    </div>
  );
}
