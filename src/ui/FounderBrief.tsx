/** CHANGED: Founder brief button + modal (company page and preview drawer). */
import { useMemo, useState } from "react";
import { useData, useUI } from "../state/AppState";
import { buildFounderBrief, briefText } from "../logic/founderBrief";
import { saveFile } from "../lib/download";
import { Modal } from "./primitives";
import { Icon } from "./Icon";

export function FounderBriefButton({ companyId, small }: { companyId: string; small?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className={`btn ${small ? "sm" : ""}`} onClick={() => setOpen(true)} title="Everything you know about this company on one page"><Icon name="info" size={small ? 13 : 14} />Founder brief</button>
      {open && <FounderBriefModal companyId={companyId} onClose={() => setOpen(false)} />}
    </>
  );
}

export function FounderBriefModal({ companyId, onClose }: { companyId: string; onClose: () => void }) {
  const { data } = useData();
  const ui = useUI();
  const m = useMemo(() => buildFounderBrief(data, companyId), [data, companyId]);
  const [busy, setBusy] = useState(false);
  if (!m) return null;
  const copy = async () => { try { await navigator.clipboard.writeText(briefText(m)); ui.toast("Brief copied"); } catch { ui.toast("Couldn’t copy — select the text instead"); } };
  const pdf = async () => {
    setBusy(true);
    try {
      const { icNotePdf } = await import("../logic/icNote");
      const r = await saveFile(`${m.title.replace(/ — /g, " - ").replace(/[^\w .()&-]+/g, "-")}.pdf`, icNotePdf(m), "application/pdf");
      if (r === "saved") ui.toast("Brief downloaded");
    } catch (e) { ui.toast((e as Error).message || "Export failed"); } finally { setBusy(false); }
  };
  return (
    <Modal wide title={<span className="row" style={{ gap: 8 }}><Icon name="info" size={16} />{m.title}</span>} onClose={onClose} footer={<>
      <button className="btn ghost" onClick={onClose}>Close</button>
      <button className="btn" onClick={() => void copy()}><Icon name="copy" size={14} />Copy</button>
      <button className="btn primary" disabled={busy} onClick={() => void pdf()}><Icon name="download" size={14} />{busy ? "Preparing…" : "Download PDF"}</button>
    </>}>
      <div className="fb">
        <div className="fb-sub">{m.subtitle}</div>
        {m.snapshot.length > 0 && <dl className="fb-snap">{m.snapshot.map(([a, b]) => <div key={a}><dt>{a}</dt><dd>{b}</dd></div>)}</dl>}
        {m.sections.map((s) => (
          <section key={s.heading} className="fb-sec">
            <h3>{s.heading}</h3>
            {s.rows && <dl className="fb-rows">{s.rows.map(([a, b], i) => <div key={a + i}><dt>{a}</dt><dd>{b}</dd></div>)}</dl>}
            {s.paras?.map((p, i) => <p key={i}>{p}</p>)}
            {s.bullets && <div className="pcb-ask">{s.bullets.map((b) => <span key={b} className="pcb-q">{b}</span>)}</div>}
          </section>
        ))}
      </div>
    </Modal>
  );
}
