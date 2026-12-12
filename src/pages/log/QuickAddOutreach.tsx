import { useMemo, useState } from "react";
import type { OutreachChannel, OutreachStatus } from "../../domain/types";
import { OUTREACH_CHANNELS, OUTREACH_STATUSES } from "../../domain/options";
import { parseCompanyList } from "../../logic/entryForm";
import { ChipGroup, Field } from "../../ui/primitives";
import { Icon } from "../../ui/Icon";
import { rememberedDefaults } from "../../logic/entryForm";

export function QuickAddOutreach({ existingNames, onAdd, onCancel }: {
  existingNames: Set<string>;
  onAdd: (names: string[], channel: OutreachChannel, status: OutreachStatus, sector: string) => void;
  onCancel: () => void;
}) {
  const [text, setText] = useState("");
  const [channel, setChannel] = useState<OutreachChannel>(rememberedDefaults().channel ?? "email");
  const [status, setStatus] = useState<OutreachStatus>("sent");
  const [sector, setSector] = useState("");
  const names = useMemo(() => parseCompanyList(text), [text]);
  const fresh = names.filter((n) => !existingNames.has(n.toLowerCase()));
  const dupes = names.length - fresh.length;

  return (
    <div className="editor" onKeyDown={(e) => {
      if (e.key === "Escape") { e.stopPropagation(); onCancel(); }
      if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && fresh.length) { e.preventDefault(); onAdd(fresh, channel, status, sector); }
    }}>
      <Field label="Paste company names — one per line" htmlFor="qa-names">
        <textarea id="qa-names" className="textarea" rows={6} autoFocus value={text} onChange={(e) => setText(e.target.value)}
          placeholder={"Company A\nCompany B\nCompany C"} style={{ fontFamily: "var(--mono)", fontSize: 13 }} />
      </Field>
      <div className="grid-2">
        <div className="field span-all"><span className="field-label">Channel for all</span>
          <ChipGroup label="Channel" options={OUTREACH_CHANNELS} value={channel} onChange={(v) => v && setChannel(v)} />
        </div>
        <div className="field span-all"><span className="field-label">Status for all</span>
          <ChipGroup label="Status" options={OUTREACH_STATUSES} value={status} onChange={(v) => v && setStatus(v)} toned />
        </div>
        <Field label="Sector for all" optional htmlFor="qa-sector">
          <input id="qa-sector" className="input" value={sector} onChange={(e) => setSector(e.target.value)} placeholder="Leave blank if mixed" />
        </Field>
      </div>
      <div className="editor-foot">
        <span className="editor-hint">
          {names.length === 0 ? "Known companies are matched automatically; new ones are created." :
            `${fresh.length} ${fresh.length === 1 ? "company" : "companies"} ready${dupes ? ` · ${dupes} already logged today (skipped)` : ""}`}
        </span>
        <div className="row" style={{ marginLeft: "auto" }}>
          <button type="button" className="btn ghost" onClick={onCancel}>Cancel</button>
          <button type="button" className="btn primary" disabled={!fresh.length} onClick={() => onAdd(fresh, channel, status, sector)}>
            <Icon name="plus" size={14} />Add {fresh.length || ""} {fresh.length === 1 ? "company" : "companies"}
          </button>
        </div>
      </div>
    </div>
  );
}
