import { MoreMenu, type MenuItem } from "../ui/MoreMenu";
import { openPreview, previewKind } from "../logic/decks";
import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import type { FileFolder, StoredFile, StoredFileKind } from "../domain/types";
import { useData, useUI } from "../state/AppState";
import { findCompanyByName } from "../logic/selectors";
import {
  TONE_LABEL, canOpenInBrowser, copyRich, fileTone, formatBytes, googleLink, htmlToText, htmlToWordDoc, isUrl, readPaste,
  rowsToCsv, rowsToHtml, rowsToTsv, sanitizeHtml, type PasteContent,
} from "../logic/files";
import { formatDayMonth, todayISO } from "../lib/dates";
import { uid } from "../lib/text";
import { saveFile } from "../lib/download";
import { Field, Modal, Segmented } from "../ui/primitives";
import { Icon } from "../ui/Icon";

/** Free Firestore storage is 1 GiB; base64 chunks use ~1.37× the file size. */
import { FREE_BYTES } from "../logic/files";
const enc = new TextEncoder();
const dec = new TextDecoder();

type Upload = { key: string; name: string; done: number; total: number; error?: string };
type Filter = "all" | "file" | "pasted" | "link";

export function FilesPage() {
  return (
    <div className="files-page">
      <div className="page-head">
        <div>
          <h1>Files</h1>
          <div className="sub">Upload Excel, Word, PDF or any file. Paste cells from Google Sheets, text from Google Docs, or a Google link. Download any of it again later.</div>
        </div>
      </div>
      <FilesPanel global />
    </div>
  );
}

/**
 * The file list plus upload / paste / drop. `global` listens for paste and drop
 * on the whole page (Files page); otherwise only on the panel (company page).
 */
export function FilesPanel({ companyId, global }: { companyId?: string; global?: boolean }) {
  const { data, mode, putFile, readFile, updateFile, deleteFile, upsertFolder, deleteFolder } = useData();
  const ui = useUI();
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [pasted, setPasted] = useState<PasteContent | null>(null);
  const [linkOpen, setLinkOpen] = useState(false);
  const [viewing, setViewing] = useState<StoredFile | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [q, setQ] = useState((global && ui.route.q) || "");
  useEffect(() => { if (global && ui.route.q !== undefined) { setQ(ui.route.q); setFolderState("all"); } }, [ui.route.q, ui.route.nonce]); // eslint-disable-line react-hooks/exhaustive-deps
  const [dragging, setDragging] = useState(false);
  // CHANGED: folders (Files page only). "all" | "unfiled" | folder id; remembered on this device.
  const [folder, setFolderState] = useState<string>(() => { try { return (global && localStorage.getItem("vcworklog.folder")) || "all"; } catch { return "all"; } });
  const setFolder = (v: string) => { setFolderState(v); setSelected(new Set()); try { localStorage.setItem("vcworklog.folder", v); } catch { /* ignore */ } };
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [dropOn, setDropOn] = useState<string | null>(null);
  const folders = useMemo(() => Object.values(data.folders ?? {}).sort((a, b) => a.name.localeCompare(b.name)), [data.folders]);
  const currentFolderId = global && folder !== "all" && folder !== "unfiled" && data.folders?.[folder] ? folder : undefined;
  useEffect(() => { if (global && folder !== "all" && folder !== "unfiled" && !data.folders?.[folder]) setFolderState("all"); }, [global, folder, data.folders]);
  const input = useRef<HTMLInputElement>(null);
  const panel = useRef<HTMLDivElement>(null);

  const all = useMemo(() => Object.values(data.files ?? {}), [data.files]);
  const used = all.reduce((n, f) => n + (f.size ?? 0), 0);
  const maxFile = mode === "firebase" ? 20 * 1024 * 1024 : 2 * 1024 * 1024;
  const list = useMemo(() => {
    let l = companyId ? all.filter((f) => f.companyId === companyId) : all;
    if (global && folder === "unfiled") l = l.filter((f) => !f.folderId || !data.folders?.[f.folderId]);
    else if (global && folder !== "all") l = l.filter((f) => f.folderId === folder);
    if (filter === "file") l = l.filter((f) => f.kind === "file");
    if (filter === "pasted") l = l.filter((f) => f.kind === "sheet" || f.kind === "doc");
    if (filter === "link") l = l.filter((f) => f.kind === "link");
    if (q.trim()) { const k = q.toLowerCase(); l = l.filter((f) => f.name.toLowerCase().includes(k) || (f.companyId && data.companies[f.companyId]?.name.toLowerCase().includes(k))); }
    return l.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [all, companyId, filter, q, data.companies, data.folders, folder, global]);

  const uploadFiles = useCallback(async (files: File[], into?: string | null) => {
    const folderId = into === undefined ? currentFolderId : into ?? undefined;
    for (const f of files) {
      const key = uid("u");
      if (f.size > maxFile) { ui.toast(`“${f.name}” is ${formatBytes(f.size)}. Files can be up to ${formatBytes(maxFile)}.`); continue; }
      if (used + f.size > FREE_BYTES) { ui.toast("Free storage is full. Delete some files first."); return; }
      setUploads((u) => [...u, { key, name: f.name, done: 0, total: 1 }]);
      try {
        const now = new Date().toISOString();
        const bytes = new Uint8Array(await f.arrayBuffer());
        await putFile({ id: uid("f"), kind: "file", name: f.name, mime: f.type || undefined, companyId, folderId, createdAt: now, updatedAt: now }, bytes,
          (done, total) => setUploads((u) => u.map((x) => (x.key === key ? { ...x, done, total } : x))));
        setUploads((u) => u.filter((x) => x.key !== key));
        ui.toast(`Uploaded ${f.name}`);
      } catch (e) {
        setUploads((u) => u.map((x) => (x.key === key ? { ...x, error: (e as Error).message || "Upload failed" } : x)));
      }
    }
  }, [maxFile, used, putFile, companyId, ui, currentFolderId]);

  // Paste: files upload straight away; links, cells and text open a short "save as" step.
  useEffect(() => {
    const target: HTMLElement | Window | null = global ? window : panel.current;
    if (!target) return;
    const onPaste = (ev: Event) => {
      const e = ev as ClipboardEvent;
      const t = e.target as HTMLElement;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable) || document.querySelector(".overlay")) return;
      const c = readPaste(e.clipboardData);
      if (!c) return;
      e.preventDefault();
      if (c.kind === "files") void uploadFiles(c.files); else setPasted(c);
    };
    target.addEventListener("paste", onPaste);
    return () => target.removeEventListener("paste", onPaste);
  }, [global, uploadFiles]);

  const onDrop = (e: DragEvent) => {
    e.preventDefault(); setDragging(false);
    if (e.dataTransfer.types.includes(DRAG_TYPE)) return; // a file row dropped outside a folder
    const files = Array.from(e.dataTransfer.files ?? []);
    if (files.length) { void uploadFiles(files); return; }
    const url = e.dataTransfer.getData("text/uri-list") || e.dataTransfer.getData("text/plain");
    if (url && isUrl(url.trim())) setPasted({ kind: "link", url: url.trim() });
  };

  const download = async (f: StoredFile) => {
    try {
      if (f.kind === "link") { window.open(googleLink(f.url ?? "").exportUrl ?? f.url, "_blank", "noopener"); return; }
      const bytes = await readFile(f);
      let r: string;
      if (f.kind === "sheet") r = await saveFile(`${f.name}.csv`, rowsToCsv(JSON.parse(dec.decode(bytes))), "text/csv;charset=utf-8");
      else if (f.kind === "doc") r = await saveFile(`${f.name}.doc`, htmlToWordDoc(f.name, dec.decode(bytes)), "application/msword");
      else r = await saveFile(f.name, bytes.slice().buffer as ArrayBuffer, f.mime || "application/octet-stream");
      if (r === "failed") ui.toast("Download blocked by the browser");
    } catch (e) { ui.toast((e as Error).message || "Download failed"); }
  };
  const open = async (f: StoredFile) => {
    if (f.kind === "link") { window.open(f.url, "_blank", "noopener"); return; }
    if (f.kind === "sheet" || f.kind === "doc") { setViewing(f); return; }
    if (previewKind(f)) { openPreview(f); return; } // CHANGED: in-app preview instead of a new tab / download
    try {
      const bytes = await readFile(f);
      const url = URL.createObjectURL(new Blob([bytes.slice().buffer as ArrayBuffer], { type: f.mime }));
      window.open(url, "_blank", "noopener");
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (e) { ui.toast((e as Error).message || "Couldn’t open the file"); }
  };
  // CHANGED: delete with Undo (the file's contents are kept in memory for a few seconds so Undo can put it back).
  const remove = async (f: StoredFile) => {
    let bytes: Uint8Array | null = null;
    if (f.kind !== "link") { try { bytes = await readFile(f); } catch { bytes = null; } }
    if (f.kind !== "link" && !bytes && !(await ui.confirm({ title: `Delete “${f.name}”?`, body: "This file couldn’t be read, so it can’t be restored after deleting.", confirmLabel: "Delete", danger: true }))) return;
    await deleteFile(f);
    setSelected((s) => { const v = new Set(s); v.delete(f.id); return v; });
    ui.toast(`Deleted “${f.name}”`, { action: { label: "Undo", run: () => { void (f.kind === "link" || !bytes ? updateFile(f) : putFile(f, bytes)).then(() => ui.toast("Restored")); } } });
  };
  const rename = async (f: StoredFile, name: string) => {
    const n = name.trim();
    if (n && n !== f.name) await updateFile({ ...f, name: n, updatedAt: new Date().toISOString() });
  };

  /** Save a pasted link, sheet or doc. */
  const savePasted = async (c: PasteContent, name: string, companyName: string) => {
    const now = new Date().toISOString();
    const co = companyId ?? (companyName.trim() ? findCompanyByName(data, companyName)?.id : undefined);
    const base = { id: uid("f"), name: name.trim() || "Untitled", companyId: co, folderId: currentFolderId, createdAt: now, updatedAt: now };
    if (c.kind === "link") await updateFile({ ...base, kind: "link", url: c.url });
    else if (c.kind === "sheet") await putFile({ ...base, kind: "sheet", mime: "application/json", rows: c.rows.length, cols: c.rows[0]?.length ?? 0 }, enc.encode(JSON.stringify(c.rows)));
    else if (c.kind === "doc") await putFile({ ...base, kind: "doc", mime: "text/html" }, enc.encode(c.html));
    setPasted(null); setLinkOpen(false);
    ui.toast(`Saved “${base.name}”`);
  };

  /** Move files into a folder (null = Unfiled). */
  const moveTo = async (ids: string[], folderId: string | null, folderName?: string) => {
    const now = new Date().toISOString();
    const files = ids.map((id) => data.files?.[id]).filter(Boolean) as StoredFile[];
    for (const f of files) if ((f.folderId ?? null) !== folderId) await updateFile({ ...f, folderId: (folderId ?? null) as unknown as undefined, updatedAt: now });
    setSelected(new Set());
    const name = folderId ? folderName ?? data.folders?.[folderId]?.name ?? "folder" : "Unfiled";
    ui.toast(`${files.length === 1 ? `“${files[0].name}”` : `${files.length} files`} moved to ${name}`);
  };
  /** Returns the folder id (an existing one with the same name is reused). */
  const newFolder = async (name: string): Promise<string | undefined> => {
    const n = name.trim(); if (!n) return;
    const existing = folders.find((f) => f.name.toLowerCase() === n.toLowerCase());
    if (existing) return existing.id;
    const now = new Date().toISOString();
    const f = { id: uid("d"), name: n, color: folders.length % FOLDER_COLORS, createdAt: now, updatedAt: now };
    await upsertFolder(f);
    return f.id;
  };
  const renameFolder = async (id: string, name: string) => { const f = data.folders?.[id]; const n = name.trim(); if (f && n && n !== f.name) await upsertFolder({ ...f, name: n, updatedAt: new Date().toISOString() }); };
  const removeFolder = async (id: string) => {
    const f = data.folders?.[id]; if (!f) return;
    const n = all.filter((x) => x.folderId === id).length;
    if (!(await ui.confirm({ title: `Delete folder “${f.name}”?`, body: n ? `The ${n} ${n === 1 ? "file" : "files"} inside move to Unfiled — nothing is deleted.` : "The folder is empty.", confirmLabel: "Delete folder", danger: true }))) return;
    await deleteFolder(id); if (folder === id) setFolder("all"); ui.toast("Folder deleted");
  };
  const folderDrop = (target: string | null) => ({
    onDragOver: (e: DragEvent) => { if (e.dataTransfer.types.includes(DRAG_TYPE) || e.dataTransfer.types.includes("Files")) { e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = e.dataTransfer.types.includes(DRAG_TYPE) ? "move" : "copy"; setDropOn(target ?? "unfiled"); } },
    onDragLeave: () => setDropOn(null),
    onDrop: (e: DragEvent) => {
      e.preventDefault(); e.stopPropagation(); setDropOn(null); setDragging(false);
      const raw = e.dataTransfer.getData(DRAG_TYPE);
      if (raw) { void moveTo(JSON.parse(raw) as string[], target); return; }
      const fs = Array.from(e.dataTransfer.files ?? []);
      if (fs.length) void uploadFiles(fs, target);
    },
  });
  const toggleSel = (id: string) => setSelected((s) => { const v = new Set(s); if (v.has(id)) v.delete(id); else v.add(id); return v; });

  const counts = { file: 0, pasted: 0, link: 0 } as Record<string, number>;
  (companyId ? all.filter((f) => f.companyId === companyId) : all).forEach((f) => { counts[f.kind === "file" ? "file" : f.kind === "link" ? "link" : "pasted"]++; });
  const total = counts.file + counts.pasted + counts.link;

  return (
    <div ref={panel} tabIndex={-1} className={`files-panel ${dragging ? "dragging" : ""}`}
      onDragOver={(e) => { e.preventDefault(); if (e.dataTransfer.types.includes("Files")) setDragging(true); }} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragging(false); }} onDrop={onDrop}>
      <div className="files-bar">
        <button className="btn primary" onClick={() => input.current?.click()}><Icon name="upload" size={14} />Upload files</button>
        <button className="btn" onClick={() => setLinkOpen(true)}><Icon name="link" size={14} />Add Google link</button>
        <button className="btn" onClick={async () => {
          // Reading the clipboard needs permission; when refused, Ctrl+V on the page works the same.
          try {
            const items = await navigator.clipboard.read();
            const dt = new DataTransfer();
            for (const it of items) for (const t of it.types) { if (t === "text/html" || t === "text/plain") dt.setData(t, await (await it.getType(t)).text()); }
            const c = readPaste(dt);
            if (c) setPasted(c); else ui.toast("Clipboard is empty");
          } catch { ui.toast(`Press ${navigator.platform?.includes("Mac") ? "⌘V" : "Ctrl+V"} on this page to paste`); }
        }}><Icon name="paste" size={14} />Paste from Sheets / Docs</button>
        <input ref={input} type="file" multiple hidden onChange={(e) => { const fs = Array.from(e.target.files ?? []); e.target.value = ""; if (fs.length) void uploadFiles(fs); }} />
        {global && <span className="files-usage faint">{mode === "firebase" ? `${formatBytes(used)} used of ~${Math.round(FREE_BYTES / 1024 / 1024)} MB free` : `Preview: files up to ${formatBytes(maxFile)}`}</span>}
      </div>

      {uploads.length > 0 && (
        <div className="uploads">
          {uploads.map((u) => (
            <div key={u.key} className={`upload-row ${u.error ? "err" : ""}`}>
              <span className="upload-name">{u.name}</span>
              {u.error ? <><span className="upload-err">{u.error}</span><button className="btn ghost sm" onClick={() => setUploads((x) => x.filter((y) => y.key !== u.key))}>Dismiss</button></>
                : <><span className="upload-bar"><span style={{ width: `${(u.done / u.total) * 100}%` }} /></span><span className="faint num" style={{ fontSize: 12 }}>{Math.round((u.done / u.total) * 100)}%</span></>}
            </div>
          ))}
        </div>
      )}

      {total > 0 && global && (
        <div className="row wrap" style={{ gap: 10, margin: "14px 0 10px" }}>
          <Segmented<Filter> value={filter} onChange={setFilter} options={[
            { value: "all", label: `All ${total}` }, { value: "file", label: `Uploads ${counts.file}` },
            { value: "pasted", label: `Pasted ${counts.pasted}` }, { value: "link", label: `Links ${counts.link}` },
          ]} />
          <div className="search-inline"><Icon name="search" /><input className="input sm" placeholder="Search files or company" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search files" /></div>
        </div>
      )}

      {global && total > 0 ? (
        <div className="files-layout">
          <nav className="folder-rail" aria-label="Folders">
            <button className={`folder-item ${folder === "all" ? "on" : ""}`} onClick={() => setFolder("all")}><Icon name="folder" size={15} /><span>All files</span><span className="num">{total}</span></button>
            <button className={`folder-item ${folder === "unfiled" ? "on" : ""} ${dropOn === "unfiled" ? "drop" : ""}`} onClick={() => setFolder("unfiled")} {...folderDrop(null)}>
              <Icon name="folder" size={15} /><span>Unfiled</span><span className="num">{all.filter((f) => !f.folderId || !data.folders?.[f.folderId]).length}</span>
            </button>
            {folders.length > 0 && <div className="folder-sep">Folders</div>}
            {folders.map((fo) => <FolderItem key={fo.id} fo={fo} on={folder === fo.id} drop={dropOn === fo.id} count={all.filter((f) => f.folderId === fo.id).length}
              onOpen={() => setFolder(fo.id)} onRename={(n) => renameFolder(fo.id, n)} onDelete={() => removeFolder(fo.id)} dropProps={folderDrop(fo.id)} />)}
            <NewFolder onCreate={async (n) => { const id = await newFolder(n); if (id) setFolder(id); }} />
            <p className="folder-tip">Drag files onto a folder. Uploads go into the folder you have open.</p>
          </nav>
          <div className="files-main">
            {selected.size > 0 && (
              <div className="bulk-bar">
                <b>{selected.size} selected</b>
                <MoveSelect folders={folders} label="Move to…" onPick={(id) => moveTo([...selected], id)} onNew={async (n) => { const id = await newFolder(n); if (id) await moveTo([...selected], id, n.trim()); }} />
                <button className="btn ghost sm" onClick={() => setSelected(new Set())}>Clear</button>
              </div>
            )}
            {list.length === 0 ? (
              <div className="folder-empty">{q || filter !== "all" ? "No files match." : folder === "all" ? "No files." : <>This folder is empty. Drag files here, or <button className="linklike" onClick={() => input.current?.click()}>upload into it</button>.</>}</div>
            ) : (
              <div className="card file-list">
                {list.map((f) => <FileRow key={f.id} f={f} showCompany={!companyId} onOpen={open} onDownload={download} onRemove={remove} onRename={rename}
                  onTag={(f) => updateFile({ ...f, tag: (f.tag === "deck" ? null : "deck") as unknown as StoredFile["tag"], updatedAt: new Date().toISOString() })}
                  folders={folders} showFolder={folder === "all"} selected={selected.has(f.id)} onSelect={() => toggleSel(f.id)}
                  onMove={(id) => moveTo([f.id], id)} onNewFolder={async (n) => { const id = await newFolder(n); if (id) await moveTo([f.id], id, n.trim()); }}
                  dragIds={() => (selected.has(f.id) ? [...selected] : [f.id])} />)}
              </div>
            )}
          </div>
        </div>
      ) : total === 0 ? (
        <div className="files-empty" onClick={() => input.current?.click()}>
          <Icon name="upload" size={22} />
          <b>Drop files here, or press {navigator.platform?.includes("Mac") ? "⌘V" : "Ctrl+V"} to paste</b>
          <span>Excel, Word, PDF, decks, images. Cells copied from Google Sheets and text copied from Google Docs are saved too.</span>
        </div>
      ) : list.length === 0 ? (
        <p className="faint" style={{ fontSize: 13, padding: 8 }}>No files match.</p>
      ) : (
        <div className="card file-list">
          {list.map((f) => <FileRow key={f.id} f={f} showCompany={!companyId} onOpen={open} onDownload={download} onRemove={remove} onRename={rename} onTag={(f) => updateFile({ ...f, tag: (f.tag === "deck" ? null : "deck") as unknown as StoredFile["tag"], updatedAt: new Date().toISOString() })} />)}
        </div>
      )}

      {dragging && <div className="drop-hint"><Icon name="upload" size={20} />Drop to upload</div>}
      {pasted && <SavePasteModal content={pasted} fixedCompany={!!companyId} onClose={() => setPasted(null)} onSave={savePasted} />}
      {linkOpen && <SavePasteModal content={{ kind: "link", url: "" }} fixedCompany={!!companyId} onClose={() => setLinkOpen(false)} onSave={savePasted} />}
      {viewing && <SnippetViewer f={viewing} onClose={() => setViewing(null)} onDownload={download} />}
    </div>
  );
}

function FileRow({ f, showCompany, onOpen, onDownload, onRemove, onRename, onTag, folders, showFolder, selected, onSelect, onMove, onNewFolder, dragIds }: {
  f: StoredFile; showCompany: boolean; onOpen: (f: StoredFile) => void; onDownload: (f: StoredFile) => void; onRemove: (f: StoredFile) => void; onRename: (f: StoredFile, n: string) => void; onTag: (f: StoredFile) => void;
  /** CHANGED: folder support (Files page only). */
  folders?: FileFolder[]; showFolder?: boolean; selected?: boolean; onSelect?: () => void; onMove?: (folderId: string | null) => void; onNewFolder?: (name: string) => void; dragIds?: () => string[];
}) {
  const { data } = useData();
  const ui = useUI();
  const [editing, setEditing] = useState(false);
  const tone = fileTone(f);
  const g = f.kind === "link" ? googleLink(f.url ?? "") : null;
  const company = f.companyId ? data.companies[f.companyId] : undefined;
  const meta = [
    f.kind === "link" ? g!.label : f.kind === "sheet" ? `Pasted cells · ${f.rows} × ${f.cols}` : f.kind === "doc" ? "Pasted text" : formatBytes(f.size),
    formatDayMonth(f.createdAt.slice(0, 10)),
  ];
  const openable = f.kind !== "file" || canOpenInBrowser(f.mime) || !!previewKind(f);
  const deckable = f.kind === "file" && !!f.companyId && /\.(pdf|pptx?|key)$/i.test(f.name);
  return (
    <div className={`file-row ${selected ? "selected" : ""} ${dragIds ? "draggable" : ""}`} draggable={!!dragIds && !editing}
      onDragStart={dragIds ? (e) => { const ids = dragIds(); e.dataTransfer.setData(DRAG_TYPE, JSON.stringify(ids)); e.dataTransfer.effectAllowed = "move"; (e.currentTarget as HTMLElement).classList.add("lifting");
        if (ids.length > 1) { const g = document.createElement("div"); g.className = "drag-ghost"; g.textContent = `${ids.length} files`; document.body.appendChild(g); e.dataTransfer.setDragImage(g, 10, 10); setTimeout(() => g.remove(), 0); } } : undefined}
      onDragEnd={(e) => (e.currentTarget as HTMLElement).classList.remove("lifting")}>
      {onSelect && <button className={`check file-check ${selected ? "on" : ""}`} aria-pressed={!!selected} aria-label={`Select ${f.name}`} onClick={onSelect}><Icon name="check" size={12} /></button>}
      <span className={`file-badge ft-${tone}`}>{TONE_LABEL[tone]}</span>
      <div className="file-main">
        {editing ? (
          <input className="input sm" autoFocus defaultValue={f.name} aria-label="File name"
            onBlur={(e) => { setEditing(false); onRename(f, e.target.value); }}
            onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); if (e.key === "Escape") setEditing(false); }} />
        ) : (
          <button className="file-name linklike" onClick={() => (openable ? onOpen(f) : onDownload(f))} title={openable ? "Open" : "Download"}>{f.name}</button>
        )}
        <div className="file-meta">
          {meta.map((m, i) => <span key={i}>{m}</span>)}
          {showCompany && company && <button className="linklike file-co" onClick={() => ui.navigate({ page: "company", companyId: company.id })}>{company.name}</button>}
          {showFolder && f.folderId && data.folders?.[f.folderId] && <span className={`file-folder fc-${data.folders[f.folderId].color ?? 0}`}><Icon name="folder" size={11} />{data.folders[f.folderId].name}</span>}
        </div>
      </div>
      <div className="file-actions">
        {f.kind === "link"
          ? <>
            <a className="btn sm" href={f.url} target="_blank" rel="noreferrer noopener"><Icon name="arrow" size={13} />Open</a>
            {g?.exportUrl && <a className="btn sm" href={g.exportUrl} target="_blank" rel="noreferrer noopener" title="Downloads with your Google login"><Icon name="download" size={13} />{g.exportExt ? `.${g.exportExt}` : "Download"}</a>}
            <button className="icon-btn" title="Copy link" aria-label="Copy link" onClick={async () => { try { await navigator.clipboard.writeText(f.url ?? ""); ui.toast("Link copied"); } catch { ui.toast(f.url ?? ""); } }}><Icon name="copy" size={14} /></button>
          </>
          : <>
            {/* CHANGED: one main button + ⋯ menu for everything else */}
            {openable
              ? <button className="btn sm" onClick={() => onOpen(f)}>{f.kind === "file" ? "Preview" : "View"}</button>
              : <button className="btn sm" onClick={() => onDownload(f)}><Icon name="download" size={13} />Download</button>}
            {f.tag === "deck" && <span className="deck-tag" title="Shown as this company’s pitch deck"><Icon name="sheet" size={12} />Deck</span>}
          </>}
        <MoreMenu label={`More actions for ${f.name}`} items={[
          ...(f.kind === "link" ? [] : openable ? [{ label: f.kind === "sheet" ? "Download .csv" : f.kind === "doc" ? "Download .doc" : "Download", icon: "download", onClick: () => onDownload(f) }] : []),
          ...(deckable ? [{ label: f.tag === "deck" ? "Unmark as pitch deck" : "Mark as pitch deck", icon: "sheet", onClick: () => onTag(f) }] : []),
          { label: "Rename", icon: "edit", onClick: () => setEditing(true) },
          ...(onMove && folders ? [
            { section: "Move to folder" } as MenuItem,
            ...folders.map((d) => ({ label: d.name, icon: "folder", disabled: d.id === f.folderId, hint: d.id === f.folderId ? "here" : undefined, onClick: () => onMove(d.id) })),
            ...(f.folderId ? [{ label: "Unfiled", icon: "folder", onClick: () => onMove(null) }] : []),
            { label: "New folder…", icon: "plus", onClick: () => { const n = window.prompt("New folder name"); if (n?.trim()) onNewFolder?.(n.trim()); } },
          ] : []),
          { section: "" } as MenuItem,
          { label: "Delete", icon: "trash", danger: true, onClick: () => onRemove(f) },
        ]} />
      </div>
    </div>
  );
}

/** Name what was pasted (and optionally tag a company) before saving it. */
function SavePasteModal({ content, fixedCompany, onClose, onSave }: { content: PasteContent; fixedCompany: boolean; onClose: () => void; onSave: (c: PasteContent, name: string, company: string) => Promise<void> }) {
  const { data } = useData();
  const [url, setUrl] = useState(content.kind === "link" ? content.url : "");
  const c: PasteContent = content.kind === "link" ? { ...content, url } : content;
  const suggest = () => {
    if (c.kind === "link") { const g = googleLink(c.url); return c.title ?? (c.url ? `${g.label}${g.id ? ` · ${g.id.slice(0, 6)}` : ""}` : ""); }
    if (c.kind === "sheet") return (c.rows[0]?.find((x) => x.trim()) ?? "Pasted sheet").slice(0, 60);
    if (c.kind === "doc") return (c.text.split("\n").find((x) => x.trim()) ?? "Pasted doc").slice(0, 60);
    return "";
  };
  const [name, setName] = useState(suggest);
  const [nameTouched, setNameTouched] = useState(false);
  const [company, setCompany] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (!nameTouched && c.kind === "link") setName(suggest()); }, [url]); // eslint-disable-line react-hooks/exhaustive-deps
  const valid = c.kind !== "link" || isUrl(url);
  const title = c.kind === "link" ? "Save a link" : c.kind === "sheet" ? `Save pasted cells (${c.rows.length} × ${c.rows[0]?.length ?? 0})` : "Save pasted text";
  return (
    <Modal wide title={title} onClose={onClose} footer={<>
      <button className="btn ghost" onClick={onClose}>Cancel</button>
      <button className="btn primary" disabled={!valid || !name.trim() || busy} onClick={async () => { setBusy(true); try { await onSave(c, name, company); } finally { setBusy(false); } }}>{busy ? "Saving…" : "Save"}</button>
    </>}>
      <div className="stack">
        {c.kind === "link" && (
          <Field label="Google Docs, Sheets, Slides or Drive link (any link works)" htmlFor="pl-url">
            <input id="pl-url" className="input" autoFocus={!url} value={url} onChange={(e) => setUrl(e.target.value.trim())} placeholder="https://docs.google.com/spreadsheets/d/…" />
          </Field>
        )}
        <div className="grid-2">
          <Field label="Name" htmlFor="pl-name"><input id="pl-name" className="input" autoFocus={c.kind !== "link" || !!url} value={name} onChange={(e) => { setName(e.target.value); setNameTouched(true); }} /></Field>
          {!fixedCompany && (
            <Field label="Company" optional htmlFor="pl-co">
              <input id="pl-co" className="input" list="pl-companies" value={company} onChange={(e) => setCompany(e.target.value)} placeholder="Tag a company" />
              <datalist id="pl-companies">{Object.values(data.companies).slice(0, 300).map((x) => <option key={x.id} value={x.name} />)}</datalist>
            </Field>
          )}
        </div>
        {c.kind === "link" && isUrl(url) && googleLink(url).exportUrl && <div className="faint" style={{ fontSize: 12.5 }}>You’ll be able to download it as .{googleLink(url).exportExt ?? "file"} using your Google login.</div>}
        {c.kind === "sheet" && <div className="snippet-scroll"><SheetTable rows={c.rows.slice(0, 30)} /></div>}
        {c.kind === "sheet" && c.rows.length > 30 && <div className="faint" style={{ fontSize: 12 }}>Showing 30 of {c.rows.length} rows; all are saved.</div>}
        {c.kind === "doc" && <div className="snippet-scroll doc-snippet" dangerouslySetInnerHTML={{ __html: c.html }} />}
      </div>
    </Modal>
  );
}

function SheetTable({ rows }: { rows: string[][] }) {
  return (
    <table className="snippet-table">
      <tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>)}</tbody>
    </table>
  );
}

/** Read a pasted sheet/doc back, copy it to paste into Sheets/Docs again, or download it. */
function SnippetViewer({ f, onClose, onDownload }: { f: StoredFile; onClose: () => void; onDownload: (f: StoredFile) => void }) {
  const { readFile } = useData();
  const ui = useUI();
  const [content, setContent] = useState<{ rows?: string[][]; html?: string } | null>(null);
  const [err, setErr] = useState<string>();
  useEffect(() => {
    readFile(f).then((b) => { const s = dec.decode(b); setContent(f.kind === "sheet" ? { rows: JSON.parse(s) } : { html: sanitizeHtml(s) }); })
      .catch((e) => setErr((e as Error).message));
  }, [f, readFile]);
  const copy = async () => {
    if (!content) return;
    const ok = content.rows ? await copyRich(rowsToHtml(content.rows), rowsToTsv(content.rows)) : await copyRich(content.html!, htmlToText(content.html!));
    ui.toast(ok ? `Copied. Paste into Google ${f.kind === "sheet" ? "Sheets" : "Docs"}` : "Couldn’t copy");
  };
  return (
    <Modal wide title={f.name} onClose={onClose} footer={<>
      <span className="faint" style={{ fontSize: 12.5, marginRight: "auto" }}>Pasted {formatDayMonth(f.createdAt.slice(0, 10))}{f.createdAt.slice(0, 10) === todayISO() ? " (today)" : ""}</span>
      <button className="btn" disabled={!content} onClick={copy}><Icon name="copy" size={14} />Copy</button>
      <button className="btn primary" onClick={() => onDownload(f)}><Icon name="download" size={14} />Download {f.kind === "sheet" ? ".csv" : ".doc"}</button>
    </>}>
      {err ? <div className="notice warn"><Icon name="info" /><div>{err}</div></div>
        : !content ? <div className="faint">Loading…</div>
        : content.rows ? <div className="snippet-scroll tall"><SheetTable rows={content.rows} /></div>
        : <div className="snippet-scroll tall doc-snippet" dangerouslySetInnerHTML={{ __html: content.html! }} />}
    </Modal>
  );
}

export type { StoredFileKind };

/* ------------------------------------------------------------ CHANGED: folders */

const DRAG_TYPE = "application/x-vcworklog-files";
const FOLDER_COLORS = 8;

function FolderItem({ fo, on, drop, count, onOpen, onRename, onDelete, dropProps }: {
  fo: FileFolder; on: boolean; drop: boolean; count: number; onOpen: () => void; onRename: (n: string) => void; onDelete: () => void;
  dropProps: { onDragOver: (e: DragEvent) => void; onDragLeave: () => void; onDrop: (e: DragEvent) => void };
}) {
  const [editing, setEditing] = useState(false);
  if (editing) {
    return (
      <div className={`folder-item editing fc-${fo.color ?? 0}`}>
        <Icon name="folder" size={15} />
        <input className="input sm" autoFocus defaultValue={fo.name} aria-label="Folder name"
          onBlur={(e) => { setEditing(false); onRename(e.target.value); }}
          onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); if (e.key === "Escape") setEditing(false); }} />
      </div>
    );
  }
  return (
    <div className={`folder-item-wrap ${on ? "on" : ""} ${drop ? "drop" : ""}`} {...dropProps}>
      <button className={`folder-item fc-${fo.color ?? 0} ${on ? "on" : ""} ${drop ? "drop" : ""}`} onClick={onOpen} onDoubleClick={() => setEditing(true)} title="Double-click to rename">
        <Icon name="folder" size={15} /><span>{fo.name}</span><span className="num">{count}</span>
      </button>
      <span className="folder-actions">
        <button className="icon-btn" aria-label={`Rename folder ${fo.name}`} title="Rename" onClick={() => setEditing(true)}><Icon name="edit" size={12} /></button>
        <button className="icon-btn" aria-label={`Delete folder ${fo.name}`} title="Delete folder" onClick={onDelete}><Icon name="trash" size={12} /></button>
      </span>
    </div>
  );
}

function NewFolder({ onCreate }: { onCreate: (name: string) => void | Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [v, setV] = useState("");
  if (!open) return <button className="folder-item folder-new" onClick={() => setOpen(true)}><Icon name="plus" size={15} /><span>New folder</span></button>;
  const done = async () => { const n = v.trim(); setOpen(false); setV(""); if (n) await onCreate(n); };
  return (
    <div className="folder-item editing">
      <Icon name="folder" size={15} />
      <input className="input sm" autoFocus value={v} placeholder="Folder name" aria-label="New folder name" onChange={(e) => setV(e.target.value)}
        onBlur={() => void done()} onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); if (e.key === "Escape") { setV(""); setOpen(false); } }} />
    </div>
  );
}

/** Native select (works with touch on iPad/iPhone) to move file(s) into a folder. */
function MoveSelect({ folders, current, icon, label, onPick, onNew }: { folders: FileFolder[]; current?: string; icon?: boolean; label?: string; onPick: (id: string | null) => void; onNew: (name: string) => void }) {
  return (
    <label className={icon ? "icon-btn move-select" : "btn sm move-select"} title="Move to folder">
      <Icon name="folder" size={icon ? 14 : 13} />{!icon && (label ?? "Move to…")}
      <select aria-label="Move to folder" value="" onChange={(e) => {
        const v = e.target.value; e.target.value = "";
        if (v === "__new") { const n = window.prompt("New folder name"); if (n?.trim()) onNew(n.trim()); }
        else if (v === "__none") onPick(null);
        else if (v) onPick(v);
      }}>
        <option value="" disabled>Move to folder…</option>
        {folders.map((f) => <option key={f.id} value={f.id} disabled={f.id === current}>{f.name}{f.id === current ? " (here)" : ""}</option>)}
        {current && <option value="__none">Unfiled</option>}
        <option value="__new">+ New folder…</option>
      </select>
    </label>
  );
}
