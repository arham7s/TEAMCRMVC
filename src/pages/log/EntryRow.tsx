import { DeckButton } from "../../ui/DeckButton";
import type { AnyEntry, Company, EntryKind, OtherTask } from "../../domain/types";
import {
  CALL_OUTCOMES, IC_DECISIONS, IC_TYPES, MEETING_TYPES, NOTE_STATUSES, OUTREACH_CHANNELS, OUTREACH_STATUSES,
  TASK_CATEGORIES, TASK_STATUSES, optionLabel, optionTone,
} from "../../domain/options";
import { formatTime } from "../../lib/dates";
import { CompanyAvatar, KIND_ICON, Pill, RowMenu } from "../../ui/primitives";
import { Icon } from "../../ui/Icon";
import { useData } from "../../state/AppState";
import { openPreview } from "../../logic/decks";

/** CHANGED: uploaded Pre-/Post-IC note → opens in the in-app viewer. */
function NoteFileLink({ id }: { id: string }) {
  const { data } = useData();
  const f = data.files?.[id];
  if (!f) return <span className="faint" title="Uploading, or the upload didn't finish">File uploading…</span>;
  return <button type="button" className="linklike" onClick={(ev) => { ev.stopPropagation(); openPreview(f); }} title={f.name} style={{ display: "inline-flex", alignItems: "center", gap: 4 }}><Icon name="sheet" size={12} />{f.name.length > 28 ? f.name.slice(0, 26) + "…" : f.name}</button>;
}

export function EntryRow({ kind, entry, companies, onEdit, onDuplicate, onDelete, onOpenCompany }: {
  kind: EntryKind; entry: AnyEntry; companies: Record<string, Company>;
  onEdit: () => void; onDuplicate: () => void; onDelete: () => void; onOpenCompany?: (id: string) => void;
}) {
  const e = entry as unknown as Record<string, string | undefined>;
  const cid = e.companyId;
  const company = cid ? companies[cid] : undefined;
  const name = kind === "other" ? (entry as OtherTask).title : company?.name ?? "Unknown company";

  let meta: (string | JSX.Element)[] = [];
  let pill: { label: string; tone: ReturnType<typeof optionTone> } | null = null;
  switch (kind) {
    case "calls":
      meta = [optionLabel(MEETING_TYPES, e.meetingType as never)];
      if (e.outcome) pill = { label: optionLabel(CALL_OUTCOMES, e.outcome as never), tone: optionTone(CALL_OUTCOMES, e.outcome as never) };
      break;
    case "ics":
      meta = [optionLabel(IC_TYPES, e.icType as never)];
      if (e.decision) pill = { label: optionLabel(IC_DECISIONS, e.decision as never), tone: optionTone(IC_DECISIONS, e.decision as never) };
      break;
    case "outreach":
      meta = [optionLabel(OUTREACH_CHANNELS, e.channel as never)];
      pill = { label: optionLabel(OUTREACH_STATUSES, e.status as never), tone: optionTone(OUTREACH_STATUSES, e.status as never) };
      break;
    case "preIc":
    case "postIc":
      pill = { label: optionLabel(NOTE_STATUSES, e.status as never), tone: optionTone(NOTE_STATUSES, e.status as never) };
      if (e.docLink) meta = [<a key="doc" href={e.docLink} target="_blank" rel="noreferrer noopener" onClick={(ev) => ev.stopPropagation()} style={{ display: "inline-flex", alignItems: "center", gap: 4 }}><Icon name="link" size={12} />Document</a>];
      if (e.docFileId) meta = [...(meta ?? []), <NoteFileLink key="file" id={e.docFileId as string} />];
      break;
    case "other":
      meta = [optionLabel(TASK_CATEGORIES, e.category as never)];
      if (company) meta.push(company.name);
      pill = { label: optionLabel(TASK_STATUSES, e.status as never), tone: optionTone(TASK_STATUSES, e.status as never) };
      break;
  }
  if (kind !== "other" && company?.sector) meta.push(company.sector);
  if (entry.time) meta.unshift(formatTime(entry.time));

  return (
    <div className="entry">
      {kind === "other"
        ? <span className="avatar sm" style={{ background: "var(--k-other-soft)", color: "var(--k-other)" }}><Icon name={KIND_ICON.other} size={14} /></span>
        : <CompanyAvatar name={name} size="sm" />}
      <div className="e-main">
        <div className="e-title">
          {cid && onOpenCompany && kind !== "other"
            ? <button type="button" className="linklike" onClick={() => onOpenCompany(cid)}>{name}</button>
            : <span>{name}</span>}
          {pill && <Pill tone={pill.tone}>{pill.label}</Pill>}
          {kind !== "other" && <DeckButton companyId={cid} compact />}
        </div>
        {meta.length > 0 && <div className="e-meta">{meta.map((m, i) => <span key={i}>{m}</span>)}</div>}
        {entry.notes && <div className="e-notes" title={entry.notes}>{entry.notes}</div>}
      </div>
      <div className="e-actions">
        <button type="button" className="icon-btn" aria-label="Edit" onClick={onEdit}><Icon name="edit" size={15} /></button>
        <RowMenu items={[
          { label: "Edit", icon: "edit", onClick: onEdit },
          { label: "Duplicate", icon: "copy", onClick: onDuplicate },
          { label: "Delete", icon: "trash", onClick: onDelete, danger: true },
        ]} />
      </div>
    </div>
  );
}
