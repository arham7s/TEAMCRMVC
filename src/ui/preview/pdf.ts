// Loaded only when a PDF is opened: pdf.js (legacy build works on older iPad/iPhone Safari too).
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import workerUrl from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url";

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

export interface PdfDoc {
  pages: number;
  /** Width/height ratio of each page, for placeholders before rendering. */
  ratios: number[];
  render(page: number, canvas: HTMLCanvasElement, cssWidth: number): Promise<void>;
  destroy(): void;
}

export async function openPdf(bytes: Uint8Array): Promise<PdfDoc> {
  const doc = await pdfjs.getDocument({ data: bytes.slice() }).promise;
  const ratios: number[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const vp = (await doc.getPage(i)).getViewport({ scale: 1 });
    ratios.push(vp.width / vp.height);
  }
  return {
    pages: doc.numPages,
    ratios,
    async render(n, canvas, cssWidth) {
      const page = await doc.getPage(n);
      const base = page.getViewport({ scale: 1 });
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const vp = page.getViewport({ scale: (cssWidth / base.width) * dpr });
      canvas.width = Math.floor(vp.width); canvas.height = Math.floor(vp.height);
      canvas.style.width = `${cssWidth}px`; canvas.style.height = `${cssWidth / (base.width / base.height)}px`;
      await page.render({ canvas, viewport: vp }).promise;
    },
    destroy() { void doc.destroy(); },
  };
}

/** CHANGED: plain text of every page (for "Fill from deck"). Lines are rebuilt from text positions. */
export async function pdfPages(bytes: Uint8Array, maxPages = 40): Promise<string[]> {
  const doc = await pdfjs.getDocument({ data: bytes.slice() }).promise;
  const out: string[] = [];
  try {
    for (let i = 1; i <= Math.min(doc.numPages, maxPages); i++) {
      const tc = await (await doc.getPage(i)).getTextContent();
      const lines: { y: number; parts: { x: number; s: string }[] }[] = [];
      for (const it of tc.items as { str?: string; transform?: number[]; hasEOL?: boolean }[]) {
        if (!it.str || !it.transform) continue;
        const y = Math.round(it.transform[5]), x = it.transform[4];
        let l = lines.find((q) => Math.abs(q.y - y) <= 3);
        if (!l) { l = { y, parts: [] }; lines.push(l); }
        l.parts.push({ x, s: it.str });
      }
      lines.sort((a, b) => b.y - a.y);
      out.push(lines.map((l) => l.parts.sort((a, b) => a.x - b.x).map((p) => p.s).join(" ").replace(/\s+/g, " ").trim()).filter(Boolean).join("\n"));
    }
  } finally { void doc.destroy(); }
  return out;
}
