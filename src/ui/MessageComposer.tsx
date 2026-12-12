import { currentMemberName } from "../team/session";
import { useEffect, useMemo, useState } from "react";
import type { OutreachChannel } from "../domain/types";
import { useData, useUI } from "../state/AppState";
import { fillTemplate, templatesOf, type FillVars } from "../logic/templates";
import { Icon } from "./Icon";

/**
 * Ready-to-send outreach message from your templates, filled with the
 * founder, company and "why relevant" note. Edit, copy, or open in Gmail.
 */
export function MessageComposer({ channel, vars, to, preferId }: { channel: OutreachChannel; vars: Omit<FillVars, "me">; to?: string; preferId?: string }) {
  const { data, saveSettings } = useData();
  const ui = useUI();
  const all = templatesOf(data.settings);
  const forChannel = all.filter((t) => t.channel === channel);
  const list = forChannel.length ? forChannel : all;
  const [tid, setTid] = useState(() => (preferId && all.some((t) => t.id === preferId) ? preferId : list[0]?.id));
  useEffect(() => { if (!list.some((t) => t.id === tid)) setTid(list[0]?.id); }, [channel]); // eslint-disable-line react-hooks/exhaustive-deps
  const t = all.find((x) => x.id === tid) ?? list[0];
  const me = currentMemberName();
  const varsKey = JSON.stringify(vars);
  const filled = useMemo(() => ({
    subject: t?.subject ? fillTemplate(t.subject, { ...vars, me }) : "",
    body: t ? fillTemplate(t.body, { ...vars, me }) : "",
  }), [t, varsKey, me]); // eslint-disable-line react-hooks/exhaustive-deps
  const [body, setBody] = useState(filled.body);
  const [subject, setSubject] = useState(filled.subject);
  useEffect(() => { setBody(filled.body); setSubject(filled.subject); }, [filled]);

  const copy = async (s: string, what: string) => {
    try { await navigator.clipboard.writeText(s); ui.toast(`${what} copied`); }
    catch { ui.toast("Select the text and copy it"); }
  };
  const saveAsTemplate = async () => {
    if (!t) return;
    // Store the edit back as a template, turning the filled names into placeholders again.
    const unfill = (s: string) => {
      let out = s;
      if (vars.company) out = out.split(vars.company).join("{company}");
      const first = vars.founder?.split(/\s+/)[0];
      if (first) out = out.split(first).join("{first}");
      return out.split(me).join("{me}");
    };
    const next = all.map((x) => (x.id === t.id ? { ...x, body: unfill(body), subject: x.subject !== undefined ? unfill(subject) : undefined } : x));
    await saveSettings({ ...data.settings, templates: next });
    ui.toast(`“${t.name}” template updated`);
  };
  const gmail = channel === "email" ? `https://mail.google.com/mail/?view=cm&fs=1${to ? `&to=${encodeURIComponent(to)}` : ""}&su=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}` : undefined;
  const edited = body !== filled.body || subject !== filled.subject;

  if (!t) return null;
  return (
    <div className="composer">
      <div className="row wrap" style={{ gap: 6 }}>
        <span className="field-label">Message</span>
        <div className="chips" style={{ marginLeft: "auto" }}>
          {list.map((x) => <button key={x.id} type="button" className={`chip ${x.id === t.id ? "on" : ""}`} onClick={() => setTid(x.id)}>{x.name}</button>)}
        </div>
      </div>
      {t.subject !== undefined && <input className="input sm" value={subject} onChange={(e) => setSubject(e.target.value)} aria-label="Subject" />}
      <textarea className="textarea composer-body" value={body} onChange={(e) => setBody(e.target.value)} aria-label="Message" rows={Math.min(10, body.split("\n").length + 1)} />
      <div className="row wrap" style={{ gap: 6 }}>
        <button type="button" className="btn sm" onClick={() => copy(t.subject !== undefined ? `${subject}\n\n${body}` : body, "Message")}><Icon name="copy" size={13} />Copy message</button>
        {gmail && <a className="btn sm" href={gmail} target="_blank" rel="noreferrer noopener"><Icon name="mail" size={13} />Open in Gmail</a>}
        {edited && <button type="button" className="btn ghost sm" onClick={saveAsTemplate}><Icon name="save" size={13} />Save as my template</button>}
        <span className="faint" style={{ fontSize: 11.5, marginLeft: "auto" }}>Edit templates by changing a message and saving it</span>
      </div>
    </div>
  );
}
