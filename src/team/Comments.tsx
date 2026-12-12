import { useMemo, useRef, useState } from "react";
import { useData, useUI } from "../state/AppState";
import { useTeam } from "./TeamGate";
import { CompanyAvatar } from "../ui/primitives";
import { Icon } from "../ui/Icon";
import { uid } from "../lib/text";
import { fmtAgo } from "./Notifications";
import type { Comment } from "./types";

/** Team discussion on a deal. Type @ and a name to mention someone — they get a notification. */
export function Comments({ companyId, compact }: { companyId: string; compact?: boolean }) {
  const { data, upsertComment, deleteComment } = useData();
  const ui = useUI();
  const team = useTeam();
  const [text, setText] = useState("");
  const [atQ, setAtQ] = useState<string | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const list = useMemo(() => Object.values(data.comments ?? {}).filter((c) => c.companyId === companyId).sort((a, b) => a.createdAt.localeCompare(b.createdAt)), [data.comments, companyId]);
  const shown = compact ? list.slice(-4) : list;

  const mentionsIn = (t: string) => team.members.filter((m) => new RegExp(`@${m.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(t)).map((m) => m.id);
  const post = async () => {
    const t = text.trim(); if (!t) return;
    const now = new Date().toISOString();
    const c: Comment = { id: uid("k"), companyId, text: t, mentions: mentionsIn(t), createdAt: now, updatedAt: now };
    setText(""); setAtQ(null);
    try { await upsertComment(c); } catch (e) { setText(t); ui.toast(String((e as Error).message ?? e)); return; }
    if (c.mentions?.length) ui.toast(`${c.mentions.map(team.nameOf).join(", ")} will be notified`);
  };
  const onChange = (v: string) => {
    setText(v);
    const caret = box.current?.selectionStart ?? v.length;
    const m = v.slice(0, caret).match(/@([A-Za-z]*)$/);
    setAtQ(m ? m[1].toLowerCase() : null);
  };
  const pick = (name: string) => {
    const caret = box.current?.selectionStart ?? text.length;
    const before = text.slice(0, caret).replace(/@([A-Za-z]*)$/, `@${name} `);
    setText(before + text.slice(caret)); setAtQ(null);
    setTimeout(() => { box.current?.focus(); box.current?.setSelectionRange(before.length, before.length); }, 0);
  };
  const sugg = atQ !== null ? team.members.filter((m) => m.id !== team.me.id && m.name.toLowerCase().startsWith(atQ)) : [];
  const render = (t: string) => t.split(/(@[A-Za-z]+)/g).map((p, i) => (p.startsWith("@") && team.members.some((m) => m.name.toLowerCase() === p.slice(1).toLowerCase()) ? <b key={i} className="mention">{p}</b> : p));

  return (
    <div className={`comments ${compact ? "compact" : "card card-pad"}`}>
      <h3 className="comments-title"><Icon name="edit" size={14} />Team comments {list.length > 0 && <span className="faint num">{list.length}</span>}</h3>
      {list.length === 0 && <p className="faint" style={{ fontSize: 12.5 }}>No comments yet. Share a thought with the team — type @ to mention someone.</p>}
      {compact && list.length > shown.length && <p className="faint" style={{ fontSize: 12 }}>{list.length - shown.length} earlier on the deal page</p>}
      <div className="comment-list">
        {shown.map((c) => (
          <div key={c.id} className="comment">
            <CompanyAvatar name={team.nameOf(c.createdBy) || "?"} size="sm" />
            <div className="comment-body">
              <div className="comment-meta"><b>{team.nameOf(c.createdBy)}</b><span className="faint">{fmtAgo(c.createdAt)}</span>
                {(c.createdBy === team.me.id || team.isAdmin) && <button className="linklike faint" onClick={() => { void deleteComment(c.id); ui.toast("Comment deleted", { action: { label: "Undo", run: () => void upsertComment(c) } }); }}>Delete</button>}
              </div>
              <div className="comment-text">{render(c.text)}</div>
            </div>
          </div>
        ))}
      </div>
      {team.canEdit && (
        <div className="comment-add">
          <textarea ref={box} className="textarea" rows={compact ? 1 : 2} value={text} onChange={(e) => onChange(e.target.value)} placeholder="Add a comment — @ to mention" aria-label="Add a comment"
            onKeyDown={(e) => {
              if (sugg.length && (e.key === "Tab" || e.key === "Enter")) { e.preventDefault(); pick(sugg[0].name); return; }
              if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void post(); }
            }} />
          {sugg.length > 0 && <div className="mention-pop">{sugg.map((m) => <button key={m.id} onMouseDown={(e) => { e.preventDefault(); pick(m.name); }}><CompanyAvatar name={m.name} size="sm" />{m.name}</button>)}</div>}
          <button className="btn primary sm" disabled={!text.trim()} onClick={() => void post()}>Post</button>
        </div>
      )}
    </div>
  );
}
