import { pushRecent } from "../../logic/recent";
import { useEffect, useRef, useState } from "react";
import type { StoredFile } from "../../domain/types";
import { useData, useUI } from "../../state/AppState";
import { previewKind } from "../../logic/decks";
import { formatBytes } from "../../logic/files";
import { saveFile } from "../../lib/download";
import { useEscape } from "../primitives";
import { Icon } from "../Icon";
import type { PdfDoc } from "./pdf";
import type { Slide } from "./pptx";
import type { DocBlock, SheetData } from "./office";

// Kept here (not imported from ./office) so the Excel/Word reader loads only when needed.
const colName = (i: number) => { let s = ""; i++; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };

/**
 * CHANGED: in-app viewer for PDFs, PowerPoint (.pptx), images and text.
 * Opens over the page instead of downloading; Download stays one tap away.
 * Mounted once in App; open it with openPreview(file) from anywhere.
 */
export function PreviewHost() {
  const { data } = useData();
  const [id, setId] = useState<string | null>(null);
  useEffect(() => {
    const on = (e: Event) => setId((e as CustomEvent<string>).detail);
    window.addEventListener("vcworklog:preview", on);
    return () => window.removeEventListener("vcworklog:preview", on);
  }, []);
  const f = id ? data.files?.[id] : undefined;
  if (!f) return null;
  return <Viewer key={f.id} f={f} onClose={() => setId(null)} />;
}

type State =
  | { s: "loading"; done?: number; total?: number }
  | { s: "error"; msg: string }
  | { s: "pdf"; doc: PdfDoc }
  | { s: "pptx"; slides: Slide[] }
  | { s: "image"; url: string }
  | { s: "text"; text: string }
  | { s: "sheet"; sheets: SheetData[] }
  | { s: "doc"; blocks: DocBlock[] }
  | { s: "none" };

function Viewer({ f, onClose }: { f: StoredFile; onClose: () => void }) {
  const { readFile, data } = useData();
  const ui = useUI();
  const [st, setSt] = useState<State>({ s: "loading" });
  useEffect(() => pushRecent("file", f.id), [f.id]);
  const bytesRef = useRef<Uint8Array | null>(null);
  const kind = previewKind(f);
  const company = f.companyId ? data.companies[f.companyId] : undefined;
  useEscape(onClose);

  useEffect(() => {
    let alive = true;
    const cleanups: (() => void)[] = [];
    (async () => {
      try {
        if (!kind) { setSt({ s: "none" }); return; }
        const bytes = await readFile(f);
        bytesRef.current = bytes;
        if (!alive) return;
        if (kind === "pdf") {
          const { openPdf } = await import("./pdf");
          const doc = await openPdf(bytes);
          cleanups.push(() => doc.destroy());
          if (alive) setSt({ s: "pdf", doc }); else doc.destroy();
        } else if (kind === "pptx") {
          const { readPptx } = await import("./pptx");
          const { slides, urls } = await readPptx(bytes);
          cleanups.push(() => urls.forEach((u) => URL.revokeObjectURL(u)));
          if (alive) setSt({ s: "pptx", slides });
        } else if (kind === "image") {
          const url = URL.createObjectURL(new Blob([bytes.slice().buffer as ArrayBuffer], { type: f.mime || "image/png" }));
          cleanups.push(() => URL.revokeObjectURL(url));
          setSt({ s: "image", url });
        } else if (kind === "sheet") {
          const o = await import("./office");
          const sheets = /\.(csv|tsv)$/i.test(f.name) || f.mime === "text/csv" ? o.readDelimited(new TextDecoder().decode(bytes), f.name) : await o.readXlsx(bytes);
          if (alive) setSt({ s: "sheet", sheets });
        } else if (kind === "doc") {
          const { readDocx } = await import("./office");
          const { blocks, urls } = await readDocx(bytes);
          cleanups.push(() => urls.forEach((u) => URL.revokeObjectURL(u)));
          if (alive) setSt({ s: "doc", blocks });
        } else setSt({ s: "text", text: new TextDecoder().decode(bytes) });
      } catch (e) {
        if (alive) setSt({ s: "error", msg: (e as Error).message || "Couldn’t read this file" });
      }
    })();
    document.body.style.overflow = "hidden";
    return () => { alive = false; cleanups.forEach((c) => c()); document.body.style.overflow = ""; };
  }, [f.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const download = async () => {
    try {
      const bytes = bytesRef.current ?? await readFile(f);
      const r = await saveFile(f.name, bytes.slice().buffer as ArrayBuffer, f.mime || "application/octet-stream");
      if (r === "failed") ui.toast("Download blocked by the browser");
    } catch (e) { ui.toast((e as Error).message || "Download failed"); }
  };
  const count = st.s === "pdf" ? `${st.doc.pages} ${st.doc.pages === 1 ? "page" : "pages"}` : st.s === "pptx" ? `${st.slides.length} slides` : st.s === "sheet" ? `${st.sheets.length} ${st.sheets.length === 1 ? "sheet" : "sheets"}` : "";

  return (
    <div className="pv-overlay" role="dialog" aria-modal="true" aria-label={`Preview ${f.name}`}>
      <div className="pv-bar">
        <div className="pv-title">
          <b>{f.name}</b>
          <span>{[company?.name, f.tag === "deck" ? "Pitch deck" : "", count, formatBytes(f.size)].filter(Boolean).join(" · ")}</span>
        </div>
        <button className="btn sm" onClick={download}><Icon name="download" size={13} /><span className="desktop-only">Download</span></button>
        <button className="icon-btn pv-close" aria-label="Close preview" onClick={onClose}><Icon name="x" /></button>
      </div>
      <div className="pv-body">
        {st.s === "loading" && <div className="pv-msg"><span className="spinner" />Opening…</div>}
        {st.s === "error" && <div className="pv-msg">{st.msg}<button className="btn sm" onClick={download}><Icon name="download" size={13} />Download instead</button></div>}
        {st.s === "none" && <div className="pv-msg">{/\.(ppt|key)$/i.test(f.name) ? "Older PowerPoint (.ppt) and Keynote files can’t be previewed in the browser. Save it as PDF or .pptx to skim it here." : "This file type can’t be previewed here."}<button className="btn sm primary" onClick={download}><Icon name="download" size={13} />Download</button></div>}
        {st.s === "pdf" && <PdfPages doc={st.doc} />}
        {st.s === "pptx" && <PptxSlides slides={st.slides} />}
        {st.s === "image" && <img className="pv-img" src={st.url} alt={f.name} />}
        {st.s === "text" && <pre className="pv-text">{st.text}</pre>}
        {st.s === "sheet" && <SheetView sheets={st.sheets} />}
        {st.s === "doc" && <DocView blocks={st.blocks} />}
      </div>
    </div>
  );
}

/** Every page stacked for scrolling; pages render as they come into view. */
function PdfPages({ doc }: { doc: PdfDoc }) {
  const wrap = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [cur, setCur] = useState(1);
  useEffect(() => {
    const el = wrap.current; if (!el) return;
    const fit = () => setWidth(Math.min(el.clientWidth - 32, 1000));
    fit();
    const ro = new ResizeObserver(fit); ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    const el = wrap.current; if (!el || !width) return;
    const rendered = new Set<number>();
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        const n = Number((e.target as HTMLElement).dataset.page);
        if (e.isIntersecting && !rendered.has(n)) { rendered.add(n); void doc.render(n, e.target.querySelector("canvas")!, width).catch(() => rendered.delete(n)); }
      }
    }, { root: el, rootMargin: "800px 0px" });
    const seen = new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting) setCur(Number((e.target as HTMLElement).dataset.page));
    }, { root: el, threshold: 0.5 });
    el.querySelectorAll<HTMLElement>(".pv-page").forEach((p) => { io.observe(p); seen.observe(p); });
    return () => { io.disconnect(); seen.disconnect(); };
  }, [doc, width]);
  return (
    <div className="pv-scroll" ref={wrap}>
      {width > 0 && doc.ratios.map((r, i) => (
        <div key={i} className="pv-page" data-page={i + 1} style={{ width, height: width / r }}><canvas aria-label={`Page ${i + 1}`} /></div>
      ))}
      <div className="pv-counter num">{cur} / {doc.pages}</div>
    </div>
  );
}

function PptxSlides({ slides }: { slides: Slide[] }) {
  if (!slides.length) return <div className="pv-msg">No slides found in this file.</div>;
  return (
    <div className="pv-scroll">
      <div className="pv-note">Quick view of each slide’s text and pictures. Layout and fonts aren’t reproduced; download for the full design.</div>
      {slides.map((s) => (
        <section key={s.n} className="pv-slide">
          <div className="pv-slide-n">Slide {s.n}</div>
          {s.title && <h3>{s.title}</h3>}
          {s.images.length > 0 && <div className={`pv-slide-imgs n${Math.min(s.images.length, 3)}`}>{s.images.slice(0, 6).map((u) => <img key={u} src={u} alt="" loading="lazy" />)}</div>}
          {s.paragraphs.length > 0 && <ul>{s.paragraphs.map((p, i) => <li key={i}>{p}</li>)}</ul>}
          {!s.title && !s.images.length && !s.paragraphs.length && <p className="faint">No text or pictures on this slide.</p>}
        </section>
      ))}
    </div>
  );
}

/* CHANGED: spreadsheet viewer — sheet tabs, column letters, row numbers, sticky headers, find. */
function SheetView({ sheets }: { sheets: SheetData[] }) {
  const [i, setI] = useState(0);
  const [q, setQ] = useState("");
  const sh = sheets[i];
  if (!sh) return <div className="pv-msg">This workbook has no sheets to show.</div>;
  const ql = q.trim().toLowerCase();
  const covered = new Set<string>();
  const span = new Map<string, { rs: number; cs: number }>();
  for (const m of sh.merges) {
    span.set(`${m.r}:${m.c}`, { rs: m.rs, cs: m.cs });
    for (let r = m.r; r < m.r + m.rs; r++) for (let c = m.c; c < m.c + m.cs; c++) if (r !== m.r || c !== m.c) covered.add(`${r}:${c}`);
  }
  const rows = ql ? sh.rows.map((r, n) => ({ r, n })).filter(({ r }) => r.some((v) => v.toLowerCase().includes(ql))) : sh.rows.map((r, n) => ({ r, n }));
  return (
    <div className="pv-sheet">
      <div className="pv-sheet-tools">
        <div className="pv-sheet-find"><Icon name="search" size={13} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find in sheet" aria-label="Find in sheet" /></div>
        <span className="pv-sheet-count">{ql ? `${rows.length} matching rows` : `${sh.rows.length} rows × ${sh.cols} columns`}{sh.truncated ? " · showing the first part" : ""}</span>
      </div>
      <div className="pv-sheet-scroll">
        {sh.rows.length === 0 ? <div className="pv-msg">This sheet is empty.</div> : (
          <table className="pv-grid">
            <colgroup><col style={{ width: 44 }} />{Array.from({ length: sh.cols }, (_, c) => <col key={c} style={{ width: sh.widths?.[c] ?? (Math.min(320, Math.max(90, Math.max(0, ...sh.rows.slice(0, 200).map((r) => (r[c] ?? "").length)) * 7.2 + 18))) }} />)}</colgroup>
            <thead><tr><th className="rn" />{Array.from({ length: sh.cols }, (_, c) => <th key={c}>{colName(c)}</th>)}</tr></thead>
            <tbody>
              {rows.map(({ r, n }) => (
                <tr key={n}>
                  <th className="rn">{n + 1}</th>
                  {r.map((v, c) => {
                    if (!ql && covered.has(`${n}:${c}`)) return null;
                    const sp = !ql ? span.get(`${n}:${c}`) : undefined;
                    const num = v !== "" && !isNaN(Number(v.replace(/,/g, "")));
                    return <td key={c} rowSpan={sp?.rs} colSpan={sp?.cs} className={`${num ? "num" : ""} ${ql && v.toLowerCase().includes(ql) ? "hit" : ""}`} title={v.length > 60 ? v : undefined}>{v}</td>;
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {sheets.length > 1 && (
        <div className="pv-tabs" role="tablist" aria-label="Sheets">
          {sheets.map((s, n) => <button key={n} role="tab" aria-selected={n === i} className={n === i ? "on" : ""} onClick={() => { setI(n); setQ(""); }}>{s.name}</button>)}
        </div>
      )}
    </div>
  );
}

/* CHANGED: Word viewer — headings, paragraphs, lists, tables, pictures, links. */
function DocView({ blocks }: { blocks: DocBlock[] }) {
  if (!blocks.length) return <div className="pv-msg">This document is empty.</div>;
  return (
    <div className="pv-scroll">
      <article className="pv-doc">
        {blocks.map((b, i) => {
          if (b.t === "img") return <img key={i} src={b.src} alt="" className="pv-doc-img" loading="lazy" />;
          if (b.t === "table") return (
            <div key={i} className="pv-doc-table"><table><tbody>{b.rows.map((r, j) => <tr key={j}>{r.map((c, k) => <td key={k}>{c}</td>)}</tr>)}</tbody></table></div>
          );
          const runs = b.runs.map((r, j) => {
            let el: React.ReactNode = r.text;
            if (r.b) el = <strong>{el}</strong>;
            if (r.i) el = <em>{el}</em>;
            if (r.u && !r.href) el = <u>{el}</u>;
            if (r.href) el = <a href={r.href} target="_blank" rel="noreferrer noopener">{el}</a>;
            return <span key={j}>{el}</span>;
          });
          const st = (b.style ?? "").toLowerCase();
          if (!b.runs.length) return <div key={i} className="pv-doc-gap" />;
          if (st === "title") return <h1 key={i}>{runs}</h1>;
          const hm = st.match(/heading\s?(\d)/);
          if (hm) { const lvl = Math.min(4, Number(hm[1])); return lvl <= 1 ? <h2 key={i}>{runs}</h2> : lvl === 2 ? <h3 key={i}>{runs}</h3> : <h4 key={i}>{runs}</h4>; }
          if (b.list !== undefined) return <p key={i} className="pv-doc-li" style={{ marginLeft: 18 + b.list * 18 }}><span className="pv-doc-bullet">•</span>{runs}</p>;
          return <p key={i}>{runs}</p>;
        })}
      </article>
    </div>
  );
}
