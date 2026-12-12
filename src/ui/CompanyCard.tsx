import type { Company, EntryKind } from "../domain/types";
import type { CompanyStats } from "../logic/selectors";
import { formatDayMonth } from "../lib/dates";
import { CompanyAvatar, KindDot, Pill } from "./primitives";
import type { Tone } from "../domain/options";
import type { DealStage } from "../domain/types";
import { STAGE_LABEL } from "../domain/pipeline";

/**
 * Company card: the company name is the headline so a grid of cards reads as
 * a list of companies at a glance. Monogram shades come from the lotus
 * palette (same family, never a rainbow).
 */
export function CompanyCard({ company, stats, status, statusTone, note, onClick, stage }: {
  company: Company; stats?: CompanyStats; status?: string; statusTone?: Tone; note?: string; onClick: () => void;
  /** CHANGED: colour the card by deal stage (left edge + label). */
  stage?: DealStage;
}) {
  const kinds = stats ? (Object.keys(stats.kinds) as EntryKind[]) : [];
  return (
    <button type="button" className={`company-card ${stage ? `staged st-${stage}` : ""}`} onClick={onClick} aria-label={`Open ${company.name}${stage ? `, ${STAGE_LABEL[stage]}` : ""}`}>
      <div className="cc-head">
        <CompanyAvatar name={company.name} />
        <div style={{ minWidth: 0 }}>
          <div className="cc-name">{company.name}</div>
          <div className="cc-sub">{[company.sector, company.founder].filter(Boolean).join(" · ") || "No sector yet"}</div>
        </div>
      </div>
      {(status || note) && (
        <div className="row wrap" style={{ gap: 6 }}>
          {status && <Pill tone={statusTone}>{status}</Pill>}
          {note && <span className="faint" style={{ fontSize: 12 }}>{note}</span>}
        </div>
      )}
      {stats && (
        <div className="cc-foot">
          {stage
            ? <span className="cc-stage">{STAGE_LABEL[stage]}</span>
            : <span className="kind-dots">{kinds.map((k) => <KindDot key={k} kind={k} />)}</span>}
          <span className="faint">{stats.total} {stats.total === 1 ? "activity" : "activities"}{stats.lastDate ? ` · ${formatDayMonth(stats.lastDate)}` : ""}</span>
        </div>
      )}
    </button>
  );
}
