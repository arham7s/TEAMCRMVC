import type { AppData, Company } from "../domain/types";
import { EVAL_SECTIONS, EVAL_VERDICTS } from "../domain/evaluation";
import { DD_CHECKLIST } from "./types";

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const para = (s: string) => esc(s).replace(/\n/g, "<br>");
const VOTE: Record<string, string> = { yes: "Invest", maybe: "Need more", no: "Pass" };

/**
 * One self-contained, printable HTML page for an IC: company basics, the latest evaluation,
 * Pre-/Post-IC notes, DD checklist, votes (only once decided), conditions and team comments.
 */
export function icPackHtml(d: AppData, c: Company, nameOf: (id?: string) => string): string {
  const ic = c.ic ?? {};
  const ev = Object.values(d.evals ?? {}).filter((e) => e.companyId === c.id || e.companyName.trim().toLowerCase() === c.name.trim().toLowerCase()).sort((a, b) => b.date.localeCompare(a.date))[0];
  const notes = Object.values(d.logs).flatMap((l) => [...(l.preIc ?? []).map((n) => ({ ...n, kind: "Pre-IC", date: l.date })), ...(l.postIc ?? []).map((n) => ({ ...n, kind: "Post-IC", date: l.date }))]).filter((n) => n.companyId === c.id);
  const comments = Object.values(d.comments ?? {}).filter((x) => x.companyId === c.id).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const facts: [string, string | undefined][] = [["Sector", c.sector], ["Round", c.round], ["Founder", c.founder], ["Website", c.website], ["Owner", c.ownerId ? nameOf(c.ownerId) : ""], ["IC date", ic.date], ["Presenter", ic.presenterId ? nameOf(ic.presenterId) : ""], ["Amount", ic.amount]];
  const evalHtml = ev ? EVAL_SECTIONS.map((s) => {
    const rows = s.fields.filter((f) => (ev.values?.[f.k] ?? "").trim()).map((f) => `<tr><th>${esc(f.label)}</th><td>${para(ev.values[f.k])}${ev.notes?.[f.k]?.trim() ? `<div class="n">${para(ev.notes[f.k])}</div>` : ""}</td></tr>`).join("");
    return rows ? `<h3>${esc(s.title)}</h3><table>${rows}</table>` : "";
  }).join("") + (ev.verdict ? `<p><b>Verdict:</b> ${esc(EVAL_VERDICTS.find((v) => v.value === ev.verdict)?.label ?? ev.verdict)}</p>` : "") + (ev.nextSteps ? `<p><b>Next steps:</b> ${para(ev.nextSteps)}</p>` : "") : `<p class="muted">No evaluation recorded yet.</p>`;
  const votes = Object.entries(ic.votes ?? {});
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>IC pack — ${esc(c.name)}</title><style>
body{font:14px/1.5 -apple-system,Segoe UI,Inter,Roboto,sans-serif;color:#1d1d1f;max-width:820px;margin:32px auto;padding:0 24px}
h1{font-size:26px;margin:0 0 4px}h2{font-size:17px;margin:28px 0 8px;padding-bottom:4px;border-bottom:1px solid #e5e5ea}h3{font-size:14px;margin:16px 0 6px;color:#3a3a3c}
.muted,.n{color:#6e6e73}.n{font-size:12.5px;margin-top:3px}table{width:100%;border-collapse:collapse}th,td{text-align:left;vertical-align:top;padding:6px 8px;border-bottom:1px solid #f0f0f2}th{width:34%;font-weight:600;color:#3a3a3c}
.facts{display:grid;grid-template-columns:repeat(4,1fr);gap:8px 16px;margin-top:14px}.facts div{font-size:12px;color:#6e6e73}.facts b{display:block;font-size:14px;color:#1d1d1f;font-weight:600}
ul{padding-left:18px}.dec{display:inline-block;padding:2px 10px;border-radius:999px;background:#eef;font-weight:600}
@media print{body{margin:0}h2{break-after:avoid}}</style></head><body>
<div class="muted">Venture Catalysts · IC pack · ${new Date().toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}</div>
<h1>${esc(c.name)}</h1>
<div class="facts">${facts.filter(([, v]) => v).map(([k, v]) => `<div>${k}<b>${esc(v!)}</b></div>`).join("")}</div>
${ic.decision ? `<p style="margin-top:14px"><span class="dec">${ic.decision === "approved" ? "Approved" : ic.decision === "rejected" ? "Not approved" : "Deferred"}</span></p>` : ""}
<h2>Evaluation${ev ? ` <span class="muted" style="font-weight:400">· ${esc(ev.date)}</span>` : ""}</h2>${evalHtml}
<h2>Pre-IC and Post-IC notes</h2>${notes.length ? `<ul>${notes.map((n) => `<li>${n.kind} · ${esc(n.date)} · ${esc(String(n.status).replace("_", " "))}${n.docLink ? ` · <a href="${esc(n.docLink)}">${esc(n.docLink)}</a>` : ""}</li>`).join("")}</ul>` : `<p class="muted">None yet.</p>`}
<h2>Due diligence (${DD_CHECKLIST.filter((k) => ic.checklist?.[k]).length}/${DD_CHECKLIST.length})</h2><ul>${DD_CHECKLIST.map((k) => `<li>${ic.checklist?.[k] ? "✓" : "○"} ${esc(k)}</li>`).join("")}</ul>
${ic.conditions ? `<h2>Conditions</h2><p>${para(ic.conditions)}</p>` : ""}
${ic.decision && votes.length ? `<h2>Votes</h2><ul>${votes.map(([id, v]) => `<li>${esc(nameOf(id))}: ${VOTE[v.vote] ?? v.vote}</li>`).join("")}</ul>` : ""}
${comments.length ? `<h2>Team comments</h2>${comments.map((x) => `<p><b>${esc(nameOf(x.createdBy))}</b> <span class="muted">${esc(x.createdAt.slice(0, 10))}</span><br>${para(x.text)}</p>`).join("")}` : ""}
</body></html>`;
}

export function downloadHtml(name: string, html: string) {
  const url = URL.createObjectURL(new Blob([html], { type: "text/html" }));
  const a = document.createElement("a");
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
