import { addDays, formatDayMonth, todayISO, weekdayLong } from "../lib/dates";
import type { ISODate } from "../domain/types";

/** Which day an entry is logged on: Today / Yesterday / any earlier date. */
export function DayPicker({ value, onChange, compact }: { value: ISODate; onChange: (d: ISODate) => void; compact?: boolean }) {
  const today = todayISO();
  const yday = addDays(today, -1);
  const other = value !== today && value !== yday;
  return (
    <div className={`daypicker ${compact ? "compact" : ""} ${value !== today ? "past" : ""}`} role="group" aria-label="Log for which day">
      <button type="button" className={value === today ? "on" : ""} onClick={() => onChange(today)}>Today</button>
      <button type="button" className={value === yday ? "on" : ""} onClick={() => onChange(yday)}>Yesterday</button>
      <label className={`dp-date ${other ? "on" : ""}`} title="Pick an earlier day">
        <span>{other ? `${weekdayLong(value).slice(0, 3)} ${formatDayMonth(value)}` : "Earlier…"}</span>
        <input type="date" max={today} value={value} aria-label="Pick a date"
          onChange={(e) => { const v = e.target.value; if (v && v <= today) onChange(v); }} />
      </label>
    </div>
  );
}

/** "today" / "yesterday" / "Mon 6 Oct", for toasts and labels. */
export function dayLabel(d: ISODate): string {
  const t = todayISO();
  return d === t ? "today" : d === addDays(t, -1) ? "yesterday" : `${weekdayLong(d)} ${formatDayMonth(d)}`;
}
