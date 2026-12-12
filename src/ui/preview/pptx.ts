// Loaded only when a .pptx is opened: reads slide text and pictures straight from the file.
import JSZip from "jszip";

export interface Slide { n: number; title?: string; paragraphs: string[]; images: string[] }
const SHOWABLE = /\.(png|jpe?g|gif|webp|svg|bmp)$/i;
const MIME: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", svg: "image/svg+xml", bmp: "image/bmp" };

const xml = (s: string) => new DOMParser().parseFromString(s, "application/xml");
const resolve = (base: string, target: string) => {
  if (target.startsWith("/")) return target.slice(1);
  const parts = base.split("/").slice(0, -1);
  for (const seg of target.split("/")) { if (seg === "..") parts.pop(); else if (seg !== ".") parts.push(seg); }
  return parts.join("/");
};
async function rels(zip: JSZip, path: string): Promise<Map<string, string>> {
  const dir = path.split("/").slice(0, -1).join("/");
  const file = zip.file(`${dir}/_rels/${path.split("/").pop()}.rels`);
  const m = new Map<string, string>();
  if (!file) return m;
  for (const r of Array.from(xml(await file.async("string")).getElementsByTagName("Relationship"))) {
    if (r.getAttribute("TargetMode") === "External") continue;
    m.set(r.getAttribute("Id") ?? "", resolve(path, r.getAttribute("Target") ?? ""));
  }
  return m;
}

export async function readPptx(bytes: Uint8Array): Promise<{ slides: Slide[]; urls: string[] }> {
  const zip = await JSZip.loadAsync(bytes);
  // Slide order from presentation.xml; fall back to slideN numbering.
  let order: string[] = [];
  const pres = zip.file("ppt/presentation.xml");
  if (pres) {
    const pr = await rels(zip, "ppt/presentation.xml");
    order = Array.from(xml(await pres.async("string")).getElementsByTagName("p:sldId")).map((e) => pr.get(e.getAttribute("r:id") ?? "") ?? "").filter((p) => p && zip.file(p));
  }
  if (!order.length) order = Object.keys(zip.files).filter((p) => /^ppt\/slides\/slide\d+\.xml$/.test(p)).sort((a, b) => Number(a.match(/\d+/g)!.pop()) - Number(b.match(/\d+/g)!.pop()));

  const urls: string[] = [];
  const cache = new Map<string, string>();
  const slides: Slide[] = [];
  for (const [i, path] of order.entries()) {
    const doc = xml(await zip.file(path)!.async("string"));
    const r = await rels(zip, path);
    const paragraphs: string[] = [];
    let title: string | undefined;
    for (const sp of Array.from(doc.getElementsByTagName("p:sp"))) {
      const ph = sp.getElementsByTagName("p:ph")[0]?.getAttribute("type");
      const paras = Array.from(sp.getElementsByTagName("a:p")).map((p) => Array.from(p.getElementsByTagName("a:t")).map((t) => t.textContent ?? "").join("").trim()).filter(Boolean);
      if (!paras.length) continue;
      if (!title && (ph === "title" || ph === "ctrTitle")) { title = paras.join(" "); continue; }
      paragraphs.push(...paras);
    }
    const images: string[] = [];
    for (const blip of Array.from(doc.getElementsByTagName("a:blip"))) {
      const target = r.get(blip.getAttribute("r:embed") ?? "");
      if (!target || !SHOWABLE.test(target)) continue;
      let url = cache.get(target);
      if (!url) {
        const f = zip.file(target); if (!f) continue;
        const ext = target.split(".").pop()!.toLowerCase();
        url = URL.createObjectURL(new Blob([await f.async("arraybuffer")], { type: MIME[ext] ?? "image/png" }));
        cache.set(target, url); urls.push(url);
      }
      if (!images.includes(url)) images.push(url);
    }
    slides.push({ n: i + 1, title, paragraphs, images });
  }
  return { slides, urls };
}
