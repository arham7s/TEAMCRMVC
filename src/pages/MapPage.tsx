/**
 * CHANGED: Map — see everything at a glance. Two sources (your companies / the Outreach Sheet),
 * two views: a radial mind map (root → sectors → companies) and an Obsidian-style graph
 * (companies linked to sectors, founders and sources). Plain-English takeaways on the side.
 */
import { useEffect, useMemo, useRef, useState, type PointerEvent as RPE, type ReactNode } from "react";
import { forceCenter, forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY, type Simulation, type SimulationLinkDatum, type SimulationNodeDatum } from "d3-force";
import { useData, useUI } from "../state/AppState";
import {
  companyMindMap, companyTakeaways, outreachMindMap, outreachTakeaways, toGraph,
  type CompanyGroupBy, type GNode, type MapGroup, type MapItem, type MapSource, type MindMap, type OutreachGroupBy, type Takeaway,
} from "../logic/mapData";
import { STAGES } from "../domain/pipeline";
import { PROSPECT_STATUSES } from "../logic/prospects";
import { CompanyPreview } from "../ui/CompanyPreview";
import { FounderBriefButton } from "../ui/FounderBrief";
import { EmptyState, Segmented } from "../ui/primitives";
import { Icon } from "../ui/Icon";

type View = "mind" | "graph";
const ls = { get: (k: string, d: string) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } }, set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* ignore */ } } };

export function MapPage() {
  const { data } = useData();
  const ui = useUI();
  const [src, setSrc] = useState<MapSource>(() => ls.get("vcworklog.map.src", "companies") as MapSource);
  const [view, setView] = useState<View>(() => ls.get("vcworklog.map.view", "mind") as View);
  const [cBy, setCBy] = useState<CompanyGroupBy>(() => ls.get("vcworklog.map.cby", "sector") as CompanyGroupBy);
  const [oBy, setOBy] = useState<OutreachGroupBy>(() => ls.get("vcworklog.map.oby", "sector") as OutreachGroupBy);
  const [founders, setFounders] = useState(true);
  const [sources, setSources] = useState(true);
  const [q, setQ] = useState("");
  const [sel, setSel] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [focusReq, setFocusReq] = useState<{ id: string; n: number } | null>(null);

  const map = useMemo(() => (src === "companies" ? companyMindMap(data, cBy) : outreachMindMap(data, oBy)), [data, src, cBy, oBy]);
  const takeaways = useMemo(() => (src === "companies" ? companyTakeaways(data) : outreachTakeaways(data)), [data, src]);
  const graph = useMemo(() => toGraph(map, { founders, sources: sources && !(src === "companies" ? cBy === "source" : oBy === "event") }), [map, founders, sources, src, cBy, oBy]);
  const match = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return null;
    return new Set(graph.nodes.filter((n) => n.label.toLowerCase().includes(s) || n.item?.founders.some((f) => f.toLowerCase().includes(s))).map((n) => n.id));
  }, [q, graph]);
  useEffect(() => setSel(null), [src, cBy, oBy]);

  const pick = (k: string, v: string, set: (x: never) => void) => { ls.set(k, v); set(v as never); };
  const focus = (id: string) => { setSel(id); setFocusReq({ id, n: Date.now() }); };
  const selNode = graph.nodes.find((n) => n.id === sel) ?? (sel?.startsWith("g:") ? undefined : undefined);
  const empty = map.total === 0;

  return (
    <div className="map-page">
      <div className="page-head">
        <div>
          <h1>Map</h1>
          <div className="sub">{src === "companies" ? "Every company you’ve worked on" : "Everything on your Outreach Sheet"} — {map.total} {map.total === 1 ? "company" : "companies"} in {map.groups.filter((g) => !/^no |not set$/i.test(g.label)).length} {src === "companies" ? (cBy === "sector" ? "sectors" : cBy === "stage" ? "stages" : "sources") : oBy === "sector" ? "sectors" : oBy === "event" ? "events" : "statuses"}.</div>
        </div>
        <Segmented value={src} onChange={(v) => pick("vcworklog.map.src", v, setSrc)} options={[{ value: "companies", label: "Companies" }, { value: "outreach", label: "Outreach Sheet" }]} />
      </div>

      <div className="map-bar">
        <div className="seg" role="tablist" aria-label="Map view">
          <button role="tab" aria-selected={view === "mind"} className={view === "mind" ? "on" : ""} onClick={() => pick("vcworklog.map.view", "mind", setView)}><Icon name="target" size={13} /> Mind map</button>
          <button role="tab" aria-selected={view === "graph"} className={view === "graph" ? "on" : ""} onClick={() => pick("vcworklog.map.view", "graph", setView)}><Icon name="activity" size={13} /> Graph</button>
        </div>
        <label className="map-by">Group by
          {src === "companies"
            ? <select className="select sm" value={cBy} onChange={(e) => pick("vcworklog.map.cby", e.target.value, setCBy)} aria-label="Group by"><option value="sector">Sector</option><option value="stage">Stage</option><option value="source">Source</option></select>
            : <select className="select sm" value={oBy} onChange={(e) => pick("vcworklog.map.oby", e.target.value, setOBy)} aria-label="Group by"><option value="sector">Sector</option><option value="event">Event</option><option value="status">Status</option></select>}
        </label>
        {view === "graph" && <>
          <label className="pf-check"><input type="checkbox" checked={founders} onChange={(e) => setFounders(e.target.checked)} />Founders</label>
          <label className="pf-check"><input type="checkbox" checked={sources} onChange={(e) => setSources(e.target.checked)} />{src === "companies" ? "Sources" : "Events"}</label>
        </>}
        <span style={{ flex: 1 }} />
        <div className="search-inline">
          <Icon name="search" />
          <input className="input sm" placeholder="Find on the map" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Find on the map"
            onKeyDown={(e) => {
              if (e.key !== "Enter" || !match?.size) return;
              // Prefer a node whose own name matches (a founder or sector) over companies matched by founder.
              const ql = q.trim().toLowerCase();
              const best = graph.nodes.filter((n) => match.has(n.id)).sort((a, b) => Number(!a.label.toLowerCase().includes(ql)) - Number(!b.label.toLowerCase().includes(ql)) || Number(a.label.toLowerCase().startsWith(ql) ? 0 : 1) - Number(b.label.toLowerCase().startsWith(ql) ? 0 : 1))[0];
              if (best) focus(best.id);
            }} />
        </div>
      </div>

      {empty ? (
        <div className="card"><EmptyState icon={src === "companies" ? "building" : "sheet"} title={src === "companies" ? "No companies yet" : "The Outreach Sheet is empty"}
          action={<button className="btn soft" onClick={() => ui.navigate({ page: src === "companies" ? "log" : "prospects" })}>{src === "companies" ? "Log today’s work" : "Open the Outreach Sheet"}</button>}>The map fills in as you add companies.</EmptyState></div>
      ) : (
        <div className="map-layout">
          <div className="card map-canvas-card">
            {view === "mind"
              ? <MindMapView key={`${src}-${cBy}-${oBy}`} map={map} sel={sel} match={match} onSelect={setSel} focusReq={focusReq} onOpen={(it) => it.companyId && setPreview(it.companyId)} />
              : <GraphView key={`${src}-${cBy}-${oBy}-${founders}-${sources}`} nodes={graph.nodes} links={graph.links} sel={sel} match={match} onSelect={setSel} focusReq={focusReq} onOpen={(it) => it.companyId && setPreview(it.companyId)} />}
            <Legend src={src} />
          </div>
          <aside className="map-side">
            {selNode && <NodeCard node={selNode} map={map} graph={graph.nodes} onSelect={focus} onPreview={setPreview} onClose={() => setSel(null)} />}
            <div className="card card-pad">
              <div className="row" style={{ marginBottom: 8 }}><div className="eyebrow" style={{ flex: 1 }}>Takeaways</div>
                <button className="icon-btn" title="Copy takeaways" aria-label="Copy takeaways" onClick={async () => { try { await navigator.clipboard.writeText(takeaways.map((t) => `• ${t.text}`).join("\n")); ui.toast("Takeaways copied"); } catch { ui.toast("Couldn’t copy"); } }}><Icon name="copy" size={14} /></button></div>
              <ul className="takeaways">{takeaways.map((t, i) => <TakeawayRow key={i} t={t} onFocus={(id) => graph.nodes.some((n) => n.id === id) && focus(id)} />)}</ul>
            </div>
            <div className="card card-pad">
              <div className="eyebrow" style={{ marginBottom: 8 }}>Groups</div>
              <div className="map-groups">{map.groups.map((g) => (
                <button key={g.key} className={`map-group-row ${sel === `g:${g.key}` ? "on" : ""}`} onClick={() => focus(`g:${g.key}`)} style={{ ["--gh" as string]: g.hue }}>
                  <span className="mg-dot" /><span className="mg-name">{g.label}</span><span className="mg-bar"><span style={{ width: `${(g.items.length / Math.max(...map.groups.map((x) => x.items.length))) * 100}%` }} /></span><b className="num">{g.items.length}</b>
                </button>
              ))}</div>
            </div>
          </aside>
        </div>
      )}
      {preview && <CompanyPreview companyId={preview} onClose={() => setPreview(null)} />}
    </div>
  );
}

function TakeawayRow({ t, onFocus }: { t: Takeaway; onFocus: (id: string) => void }) {
  return (
    <li className={`tk ${t.tone ?? ""}`}>
      <span className="tk-dot" />
      <span>{t.text}{t.focus && <button className="linklike tk-show" onClick={() => onFocus(t.focus!)}>Show</button>}</span>
    </li>
  );
}

function Legend({ src }: { src: MapSource }) {
  return (
    <div className="map-legend">
      {src === "companies"
        ? STAGES.map((s) => <span key={s.value} className={`st-${s.value}`}><i />{s.label}</span>)
        : PROSPECT_STATUSES.map((s) => <span key={s.value} className={`ps-${s.value}`}><i />{s.label}</span>)}
      <span className="faint">Scroll to zoom · drag to move · click to select · double-click a company to open</span>
    </div>
  );
}

/* ------------------------------------------------------------- side card */

function NodeCard({ node, map, graph, onSelect, onPreview, onClose }: { node: GNode; map: MindMap; graph: GNode[]; onSelect: (id: string) => void; onPreview: (id: string) => void; onClose: () => void }) {
  const ui = useUI();
  const { data } = useData();
  const head = (title: ReactNode, sub?: ReactNode) => (
    <div className="row" style={{ alignItems: "flex-start", marginBottom: 8 }}>
      <div style={{ flex: 1, minWidth: 0 }}><div className="nc-title">{title}</div>{sub && <div className="faint" style={{ fontSize: 12.5 }}>{sub}</div>}</div>
      <button className="icon-btn" onClick={onClose} aria-label="Clear selection"><Icon name="x" size={14} /></button>
    </div>
  );
  if (node.kind === "item" && node.item) {
    const it = node.item;
    const p = it.prospectId ? data.prospects[it.prospectId] : undefined;
    return (
      <div className="card card-pad node-card">
        {head(it.label, [it.sub, it.sector].filter(Boolean).join(" · "))}
        {it.founders.length > 0 && <div className="nc-line"><Icon name="user" size={13} />{it.founders.map((f) => <button key={f} className="linklike" onClick={() => graph.some((n) => n.id === `f:${f.toLowerCase().replace(/[^a-z ]/g, "").trim()}`) && onSelect(`f:${f.toLowerCase().replace(/[^a-z ]/g, "").trim()}`)}>{f}</button>)}</div>}
        {it.source && <div className="nc-line"><Icon name="link" size={13} />{it.source}</div>}
        {p?.notes && <div className="nc-note">{p.notes}</div>}
        {it.flags.length > 0 && <div className="nc-flags">{it.flags.map((f) => <span key={f} className="pill warn">{f}</span>)}</div>}
        <div className="row wrap" style={{ gap: 6, marginTop: 10 }}>
          {it.companyId && <button className="btn sm primary" onClick={() => onPreview(it.companyId!)}>Preview</button>}
          {it.companyId && <button className="btn sm" onClick={() => ui.navigate({ page: "company", companyId: it.companyId! })}>Open<Icon name="right" size={13} /></button>}
          {it.companyId && <FounderBriefButton companyId={it.companyId} small />}
          {it.prospectId && <button className="btn sm" onClick={() => ui.navigate({ page: "prospects", q: it.label })}>Outreach Sheet<Icon name="right" size={13} /></button>}
        </div>
      </div>
    );
  }
  if (node.kind === "group" && node.group) return <GroupCard g={node.group} onSelect={onSelect} head={head} />;
  // founder / source / root: list connected items
  const linked = map.groups.flatMap((g) => g.items).filter((it) => (node.kind === "founder" ? it.founders.some((f) => `f:${f.toLowerCase().replace(/[^a-z ]/g, "").trim()}` === node.id) : `s:${it.source.toLowerCase()}` === node.id));
  return (
    <div className="card card-pad node-card">
      {head(node.label, node.kind === "founder" ? "Founder" : "Source")}
      <div className="stack sm">{linked.map((it) => <button key={it.id} className={`nc-item ${it.tone}`} onClick={() => onSelect(it.id)}><i />{it.label}<span className="faint">{it.sub}</span></button>)}</div>
    </div>
  );
}

function GroupCard({ g, onSelect, head }: { g: MapGroup; onSelect: (id: string) => void; head: (t: ReactNode, s?: ReactNode) => ReactNode }) {
  const tones = new Map<string, number>();
  g.items.forEach((i) => tones.set(i.tone, (tones.get(i.tone) ?? 0) + 1));
  const label = (t: string) => STAGES.find((s) => `st-${s.value}` === t)?.label ?? PROSPECT_STATUSES.find((s) => `ps-${s.value}` === t)?.label ?? t;
  const flagged = g.items.filter((i) => i.flags.length).length;
  return (
    <div className="card card-pad node-card">
      {head(g.label, `${g.items.length} ${g.items.length === 1 ? "company" : "companies"}${flagged ? ` · ${flagged} need attention` : ""}`)}
      <div className="nc-mix">{[...tones.entries()].map(([t, n]) => <span key={t} className={t}><i />{n} {label(t).toLowerCase()}</span>)}</div>
      <div className="stack sm nc-list">{g.items.slice(0, 40).map((it) => <button key={it.id} className={`nc-item ${it.tone}`} onClick={() => onSelect(it.id)}><i />{it.label}<span className="faint">{it.flags[0] ?? it.sub}</span></button>)}
        {g.items.length > 40 && <div className="faint" style={{ fontSize: 12 }}>+{g.items.length - 40} more</div>}</div>
    </div>
  );
}

/* ------------------------------------------------------- pan / zoom */

interface T { k: number; x: number; y: number }
function usePanZoom(initial: T) {
  const [t, setT] = useState<T>(initial);
  const ref = useRef<SVGSVGElement>(null);
  const drag = useRef<{ x: number; y: number; tx: number; ty: number; moved: boolean } | null>(null);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const mx = e.clientX - r.left, my = e.clientY - r.top;
      setT((p) => { const k = Math.min(4, Math.max(0.15, p.k * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)))); return { k, x: mx - ((mx - p.x) * k) / p.k, y: my - ((my - p.y) * k) / p.k }; });
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, []);
  const bg = {
    onPointerDown: (e: RPE<SVGSVGElement>) => { if ((e.target as Element).closest("[data-node]")) return; drag.current = { x: e.clientX, y: e.clientY, tx: t.x, ty: t.y, moved: false }; (e.currentTarget as Element).setPointerCapture(e.pointerId); },
    onPointerMove: (e: RPE<SVGSVGElement>) => { const d = drag.current; if (!d) return; if (Math.abs(e.clientX - d.x) + Math.abs(e.clientY - d.y) > 3) d.moved = true; setT((p) => ({ ...p, x: d.tx + e.clientX - d.x, y: d.ty + e.clientY - d.y })); },
    onPointerUp: () => { drag.current = null; },
  };
  /** Fit a world-space box into the view. */
  const fit = (b: { x0: number; y0: number; x1: number; y1: number }, pad = 40) => {
    const el = ref.current; if (!el) return;
    const w = el.clientWidth, h = el.clientHeight;
    const k = Math.min(2, Math.max(0.15, Math.min((w - pad * 2) / Math.max(1, b.x1 - b.x0), (h - pad * 2) / Math.max(1, b.y1 - b.y0))));
    setT({ k, x: w / 2 - ((b.x0 + b.x1) / 2) * k, y: h / 2 - ((b.y0 + b.y1) / 2) * k });
  };
  const centerOn = (x: number, y: number, k?: number) => { const el = ref.current; if (!el) return; setT((p) => { const kk = k ?? Math.max(p.k, 1.1); return { k: kk, x: el.clientWidth / 2 - x * kk, y: el.clientHeight / 2 - y * kk }; }); };
  return { t, setT, ref, bg, fit, centerOn };
}

function ZoomButtons({ onIn, onOut, onFit }: { onIn: () => void; onOut: () => void; onFit: () => void }) {
  return (
    <div className="map-zoom">
      <button className="icon-btn" onClick={onIn} aria-label="Zoom in" title="Zoom in"><Icon name="plus" size={14} /></button>
      <button className="icon-btn" onClick={onOut} aria-label="Zoom out" title="Zoom out"><span style={{ fontWeight: 700, fontSize: 16, lineHeight: 1 }}>−</span></button>
      <button className="icon-btn" onClick={onFit} aria-label="Fit to screen" title="Fit to screen"><Icon name="target" size={14} /></button>
    </div>
  );
}

/* ------------------------------------------------------------ mind map */

interface Pos { x: number; y: number; a: number }
function MindMapView({ map, sel, match, onSelect, onOpen, focusReq }: { map: MindMap; sel: string | null; match: Set<string> | null; onSelect: (id: string | null) => void; onOpen: (it: MapItem) => void; focusReq: { id: string; n: number } | null }) {
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set(map.total > 80 ? map.groups.filter((g) => g.items.length > 14).map((g) => g.key) : []));
  const pz = usePanZoom({ k: 1, x: 0, y: 0 });

  const layout = useMemo(() => {
    const groups = map.groups;
    const w = groups.map((g) => (collapsed.has(g.key) ? 1.6 : Math.max(1.6, g.items.length)));
    const W = w.reduce((a, b) => a + b, 0) || 1;
    const R1 = Math.max(170, groups.length * 26);
    const gp: Record<string, Pos> = {};
    const ip: Record<string, Pos & { ring: number }> = {};
    let a0 = -Math.PI / 2;
    groups.forEach((g, gi) => {
      const span = (2 * Math.PI * w[gi]) / W;
      const mid = a0 + span / 2;
      gp[g.key] = { x: Math.cos(mid) * R1, y: Math.sin(mid) * R1, a: mid };
      if (!collapsed.has(g.key)) {
        const n = g.items.length;
        const R2 = R1 + 150;
        const cap = Math.max(1, Math.floor((span * 0.9 * R2) / 17));
        const rings = Math.ceil(n / cap);
        g.items.forEach((it, i) => {
          const ring = i % rings, idx = Math.floor(i / rings);
          const per = Math.ceil(n / rings);
          const a = per === 1 && rings === 1 ? mid : a0 + span * 0.05 + (span * 0.9 * (idx + 0.5 + (ring % 2 ? 0.5 : 0))) / per;
          const R = R2 + ring * 165;
          ip[it.id] = { x: Math.cos(a) * R, y: Math.sin(a) * R, a, ring };
        });
      }
      a0 += span;
    });
    const xs = [...Object.values(gp), ...Object.values(ip)].map((p) => p.x), ys = [...Object.values(gp), ...Object.values(ip)].map((p) => p.y);
    return { gp, ip, box: { x0: Math.min(-120, ...xs) - 160, y0: Math.min(-60, ...ys) - 40, x1: Math.max(120, ...xs) + 160, y1: Math.max(60, ...ys) + 40 } };
  }, [map, collapsed]);

  const fitAll = () => pz.fit(layout.box, 20);
  useEffect(() => { fitAll(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // CHANGED: handle each focus request once, so "Collapse all" afterwards isn't undone.
  const handled = useRef(0);
  useEffect(() => {
    if (!focusReq || handled.current === focusReq.n) return;
    const id = focusReq.id;
    if (id.startsWith("g:")) { const k = id.slice(2); const p = layout.gp[k]; if (p) pz.centerOn(p.x, p.y, 1.1); handled.current = focusReq.n; return; }
    const g = map.groups.find((x) => x.items.some((i) => i.id === id));
    if (g && collapsed.has(g.key)) { setCollapsed((s) => { const n = new Set(s); n.delete(g.key); return n; }); return; }
    const p = layout.ip[id]; if (p) pz.centerOn(p.x, p.y, 1.3);
    handled.current = focusReq.n;
  }, [focusReq, layout]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggle = (k: string) => setCollapsed((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const dimmed = (id: string, groupKey: string) => (match ? !match.has(id) && !match.has(`g:${groupKey}`) : sel ? !(sel === id || sel === `g:${groupKey}`) : false);
  const short = (s: string, n = 22) => (s.length > n ? s.slice(0, n - 1) + "…" : s);
  const { t } = pz;

  return (
    <div className="map-wrap">
      <svg ref={pz.ref} className="map-svg mind" {...pz.bg} onClick={(e) => { if (!(e.target as Element).closest("[data-node]")) onSelect(null); }} role="img" aria-label="Mind map">
        <g transform={`translate(${t.x},${t.y}) scale(${t.k})`}>
          {map.groups.map((g) => {
            const p = layout.gp[g.key];
            const dimG = dimmed(`g:${g.key}`, g.key) && !(sel && map.groups.find((x) => x.key === g.key)?.items.some((i) => i.id === sel));
            return (
              <g key={g.key} style={{ ["--gh" as string]: g.hue }} className={dimG ? "dim" : ""}>
                <path className="mm-link root" d={`M0,0 Q${p.x * 0.5},${p.y * 0.5 - 0} ${p.x},${p.y}`} />
                {!collapsed.has(g.key) && g.items.map((it) => {
                  const ip = layout.ip[it.id]; if (!ip) return null;
                  const c1 = { x: p.x + Math.cos(p.a) * 60, y: p.y + Math.sin(p.a) * 60 };
                  return <path key={it.id} className={`mm-link ${dimmed(it.id, g.key) ? "dim" : ""}`} d={`M${p.x},${p.y} C${c1.x},${c1.y} ${ip.x - Math.cos(ip.a) * 50},${ip.y - Math.sin(ip.a) * 50} ${ip.x},${ip.y}`} />;
                })}
              </g>
            );
          })}
          {map.groups.map((g) => {
            const p = layout.gp[g.key];
            const isC = collapsed.has(g.key);
            return (
              <g key={g.key} style={{ ["--gh" as string]: g.hue }}>
                {!isC && g.items.map((it) => {
                  const ip = layout.ip[it.id]; if (!ip) return null;
                  const right = Math.cos(ip.a) >= 0;
                  return (
                    <g key={it.id} data-node className={`mm-item ${it.tone} ${sel === it.id ? "sel" : ""} ${dimmed(it.id, g.key) ? "dim" : ""} ${match?.has(it.id) ? "hit" : ""}`} transform={`translate(${ip.x},${ip.y})`}
                      onClick={(e) => { e.stopPropagation(); onSelect(it.id); }} onDoubleClick={() => onOpen(it)}>
                      <circle r={4 + it.weight * 1.3} />
                      {it.flags.length > 0 && <circle className="flag" r={2.4} cx={5 + it.weight} cy={-5 - it.weight} />}
                      <text x={right ? 10 + it.weight : -10 - it.weight} y={4} textAnchor={right ? "start" : "end"}>{short(it.label)}</text>
                      <title>{`${it.label}${it.sub ? ` — ${it.sub}` : ""}${it.flags.length ? `\n${it.flags.join(" · ")}` : ""}`}</title>
                    </g>
                  );
                })}
                <g data-node className={`mm-group ${sel === `g:${g.key}` ? "sel" : ""} ${dimmed(`g:${g.key}`, g.key) && !(match && g.items.some((i) => match.has(i.id))) ? "dim" : ""}`} transform={`translate(${p.x},${p.y})`}
                  onClick={(e) => { e.stopPropagation(); onSelect(`g:${g.key}`); }} onDoubleClick={() => toggle(g.key)}>
                  <rect x={-Math.max(44, short(g.label, 20).length * 3.9 + 26)} y={-15} width={Math.max(88, short(g.label, 20).length * 7.8 + 52)} height={30} rx={15} />
                  <text y={4} x={-8} textAnchor="middle">{short(g.label, 20)}</text>
                  <g className="mm-count" transform={`translate(${Math.max(44, short(g.label, 20).length * 3.9 + 26) - 15},0)`} onClick={(e) => { e.stopPropagation(); toggle(g.key); }}>
                    <circle r={11} /><text y={4} textAnchor="middle">{isC ? `+${g.items.length}` : g.items.length}</text>
                    <title>{isC ? "Expand" : "Collapse"}</title>
                  </g>
                </g>
              </g>
            );
          })}
          <g className="mm-root" data-node onClick={(e) => { e.stopPropagation(); onSelect(null); }}>
            <circle r={52} />
            <text y={-2} textAnchor="middle" style={{ fontSize: map.root.length > 11 ? 11.5 : undefined }}>{map.root}</text>
            <text y={15} textAnchor="middle" className="sub">{map.total} · {map.groups.length} groups</text>
          </g>
        </g>
      </svg>
      <div className="map-tools">
        <button className="btn sm ghost" onClick={() => setCollapsed(new Set())}>Expand all</button>
        <button className="btn sm ghost" onClick={() => setCollapsed(new Set(map.groups.map((g) => g.key)))}>Collapse all</button>
      </div>
      <ZoomButtons onIn={() => pz.setT((p) => ({ ...p, k: Math.min(4, p.k * 1.25) }))} onOut={() => pz.setT((p) => ({ ...p, k: Math.max(0.15, p.k / 1.25) }))} onFit={fitAll} />
    </div>
  );
}

/* --------------------------------------------------------------- graph */

type SimNode = GNode & SimulationNodeDatum;
type SimLink = SimulationLinkDatum<SimNode> & { kind: string };

function GraphView({ nodes: input, links: inLinks, sel, match, onSelect, onOpen, focusReq }: { nodes: GNode[]; links: { source: string; target: string; kind: string }[]; sel: string | null; match: Set<string> | null; onSelect: (id: string | null) => void; onOpen: (it: MapItem) => void; focusReq: { id: string; n: number } | null }) {
  const pz = usePanZoom({ k: 1, x: 0, y: 0 });
  const [hover, setHover] = useState<string | null>(null);
  const [, setTick] = useState(0);
  const sim = useRef<Simulation<SimNode, SimLink> | null>(null);
  const { nodes, links, nb } = useMemo(() => {
    const nodes: SimNode[] = input.map((n) => ({ ...n }));
    const links: SimLink[] = inLinks.map((l) => ({ ...l }));
    const nb = new Map<string, Set<string>>();
    for (const l of inLinks) { (nb.get(l.source) ?? nb.set(l.source, new Set()).get(l.source)!).add(l.target); (nb.get(l.target) ?? nb.set(l.target, new Set()).get(l.target)!).add(l.source); }
    return { nodes, links, nb };
  }, [input, inLinks]);
  const byId = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);

  useEffect(() => {
    const s = forceSimulation<SimNode, SimLink>(nodes)
      .force("link", forceLink<SimNode, SimLink>(links).id((d) => d.id).distance((l) => (l.kind === "group" ? 46 : l.kind === "founder" ? 26 : 70)).strength((l) => (l.kind === "group" ? 0.7 : 0.25)))
      .force("charge", forceManyBody<SimNode>().strength((n) => (n.kind === "group" ? -260 : n.kind === "source" ? -120 : -45)))
      .force("collide", forceCollide<SimNode>((n) => n.r + 3))
      .force("center", forceCenter(0, 0))
      .force("x", forceX(0).strength(0.04)).force("y", forceY(0).strength(0.04))
      .stop();
    for (let i = 0; i < 260; i++) s.tick();
    sim.current = s;
    let raf = 0;
    s.on("tick", () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => setTick((x) => x + 1)); });
    setTick((x) => x + 1);
    requestAnimationFrame(() => fitAll());
    return () => { s.stop(); cancelAnimationFrame(raf); };
  }, [nodes, links]); // eslint-disable-line react-hooks/exhaustive-deps

  const box = () => {
    const xs = nodes.map((n) => n.x ?? 0), ys = nodes.map((n) => n.y ?? 0);
    return { x0: Math.min(...xs) - 60, y0: Math.min(...ys) - 30, x1: Math.max(...xs) + 60, y1: Math.max(...ys) + 30 };
  };
  const fitAll = () => nodes.length && pz.fit(box(), 30);
  useEffect(() => { if (!focusReq) return; const n = byId.get(focusReq.id); if (n) pz.centerOn(n.x ?? 0, n.y ?? 0, 1.6); }, [focusReq]); // eslint-disable-line react-hooks/exhaustive-deps

  // Node drag (pins while dragging, like Obsidian).
  const dragging = useRef<{ id: string; moved: boolean } | null>(null);
  const toWorld = (cx: number, cy: number) => { const r = pz.ref.current!.getBoundingClientRect(); return { x: (cx - r.left - pz.t.x) / pz.t.k, y: (cy - r.top - pz.t.y) / pz.t.k }; };
  const nodeDown = (e: RPE<SVGGElement>, n: SimNode) => { e.stopPropagation(); (e.currentTarget as Element).setPointerCapture(e.pointerId); dragging.current = { id: n.id, moved: false }; n.fx = n.x; n.fy = n.y; sim.current?.alphaTarget(0.25).restart(); };
  const nodeMove = (e: RPE<SVGGElement>, n: SimNode) => { if (dragging.current?.id !== n.id) return; dragging.current.moved = true; const w = toWorld(e.clientX, e.clientY); n.fx = w.x; n.fy = w.y; };
  const nodeUp = (n: SimNode) => { const d = dragging.current; dragging.current = null; n.fx = null; n.fy = null; sim.current?.alphaTarget(0); if (d && !d.moved) onSelect(n.id); };

  const focusId = hover ?? sel;
  const near = focusId ? new Set([focusId, ...(nb.get(focusId) ?? [])]) : null;
  const isDim = (id: string) => (match ? !match.has(id) : near ? !near.has(id) : false);
  const showLabel = (n: SimNode) => n.kind === "group" || n.kind === "source" || pz.t.k > 1.15 || (near?.has(n.id) ?? false) || (match?.has(n.id) ?? false) || (n.kind === "item" && n.r > 7 && pz.t.k > 0.7);
  const { t } = pz;

  return (
    <div className="map-wrap">
      <svg ref={pz.ref} className="map-svg graph" {...pz.bg} onClick={(e) => { if (!(e.target as Element).closest("[data-node]")) onSelect(null); }} role="img" aria-label="Graph">
        <g transform={`translate(${t.x},${t.y}) scale(${t.k})`}>
          {links.map((l, i) => {
            const s = l.source as SimNode, d = l.target as SimNode;
            const on = near && near.has(s.id) && near.has(d.id) && (s.id === focusId || d.id === focusId);
            return <line key={i} className={`g-link ${l.kind} ${on ? "on" : ""} ${(match ? !(match.has(s.id) || match.has(d.id)) : near && !on) ? "dim" : ""}`} x1={s.x} y1={s.y} x2={d.x} y2={d.y} />;
          })}
          {nodes.map((n) => (
            <g key={n.id} data-node className={`g-node ${n.kind} ${n.tone ?? ""} ${sel === n.id ? "sel" : ""} ${isDim(n.id) ? "dim" : ""} ${match?.has(n.id) ? "hit" : ""}`}
              transform={`translate(${n.x ?? 0},${n.y ?? 0})`} style={n.hue !== undefined ? { ["--gh" as string]: n.hue } : undefined}
              onPointerDown={(e) => nodeDown(e, n)} onPointerMove={(e) => nodeMove(e, n)} onPointerUp={() => nodeUp(n)}
              onPointerEnter={() => setHover(n.id)} onPointerLeave={() => setHover((h) => (h === n.id ? null : h))}
              onDoubleClick={() => n.item && onOpen(n.item)}>
              {n.kind === "source" ? <rect x={-n.r} y={-n.r} width={n.r * 2} height={n.r * 2} rx={2} transform="rotate(45)" /> : <circle r={n.r} />}
              {n.item?.flags.length ? <circle className="flag" r={2.2} cx={n.r * 0.8} cy={-n.r * 0.8} /> : null}
              {showLabel(n) && <text y={n.r + 11} textAnchor="middle" style={{ fontSize: (n.kind === "group" ? 12.5 : 10.5) / Math.max(0.8, Math.min(1.6, t.k)) }}>{n.label.length > 26 ? n.label.slice(0, 25) + "…" : n.label}</text>}
              <title>{n.label}{n.item?.sub ? ` — ${n.item.sub}` : ""}</title>
            </g>
          ))}
        </g>
      </svg>
      <ZoomButtons onIn={() => pz.setT((p) => ({ ...p, k: Math.min(4, p.k * 1.25) }))} onOut={() => pz.setT((p) => ({ ...p, k: Math.max(0.15, p.k / 1.25) }))} onFit={() => fitAll()} />
    </div>
  );
}
