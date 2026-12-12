import { useRef, useState } from "react";
import { useData, useUI } from "../state/AppState";
import { DECK_ACCEPT, decksForCompany, mimeFor, openPreview } from "../logic/decks";
import { formatBytes } from "../logic/files";
import { uid } from "../lib/text";
import { Icon } from "./Icon";

/**
 * CHANGED: one tap to the company's pitch deck (opens the in-app preview, no download).
 * compact = small chip for lists; allowAdd = upload one here when there isn't one yet.
 */
export function DeckButton({ companyId, compact, allowAdd }: { companyId?: string; compact?: boolean; allowAdd?: boolean }) {
  const { data, putFile, mode } = useData();
  const ui = useUI();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  if (!companyId) return null;
  const decks = decksForCompany(data, companyId);
  const company = data.companies[companyId];

  const upload = async (file: File) => {
    const max = mode === "firebase" ? 20 * 1024 * 1024 : 2 * 1024 * 1024;
    if (file.size > max) { ui.toast(`“${file.name}” is ${formatBytes(file.size)}. Decks can be up to ${formatBytes(max)}.`); return; }
    setBusy(true);
    try {
      const now = new Date().toISOString();
      await putFile({ id: uid("f"), kind: "file", tag: "deck", name: file.name, mime: mimeFor(file.name, file.type), companyId, createdAt: now, updatedAt: now }, new Uint8Array(await file.arrayBuffer()));
      ui.toast(`Pitch deck saved${company ? ` to ${company.name}` : ""}`);
    } catch (e) { ui.toast(`Upload failed: ${(e as Error).message || "try again"}`); }
    finally { setBusy(false); }
  };
  const picker = <input ref={input} type="file" accept={DECK_ACCEPT} hidden aria-label="Pitch deck file" onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f); e.target.value = ""; }} />;

  if (!decks.length) {
    if (!allowAdd) return null;
    return <>{picker}<button className="btn" disabled={busy} onClick={() => input.current?.click()}><Icon name="upload" size={14} />{busy ? "Uploading…" : "Add pitch deck"}</button></>;
  }
  const [latest] = decks;
  if (compact) {
    return (
      <button type="button" className="deck-pill" title={`Preview ${latest.name}${decks.length > 1 ? ` (+${decks.length - 1} older)` : ""}`} aria-label={`Preview pitch deck ${latest.name}`}
        onClick={(e) => { e.stopPropagation(); openPreview(latest); }}>
        <Icon name="sheet" size={11} />Deck
      </button>
    );
  }
  return (
    <>
      {picker}
      <button className="btn" onClick={() => openPreview(latest)} title={latest.name}><Icon name="sheet" size={14} />Pitch deck</button>
      {decks.length > 1 && decks.slice(1, 3).map((d) => <button key={d.id} className="btn ghost sm" onClick={() => openPreview(d)} title={d.name}>Older deck</button>)}
      {allowAdd && <button className="icon-btn" title="Add a newer deck" aria-label="Add a newer pitch deck" disabled={busy} onClick={() => input.current?.click()}><Icon name="upload" size={14} /></button>}
    </>
  );
}
