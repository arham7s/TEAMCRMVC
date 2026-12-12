import type { AppData, StoredFile } from "../domain/types";

export type PreviewKind = "pdf" | "pptx" | "image" | "text" | "sheet" | "doc";
const ext = (n: string) => (n.match(/\.([a-z0-9]+)$/i)?.[1] ?? "").toLowerCase();

/** What the in-app viewer can show for this file (null = download only). */
export function previewKind(f: Pick<StoredFile, "name" | "mime" | "kind">): PreviewKind | null {
  if (f.kind !== "file") return null;
  const e = ext(f.name), m = f.mime ?? "";
  if (m === "application/pdf" || e === "pdf") return "pdf";
  if (m.includes("presentationml") || e === "pptx") return "pptx";
  if (/^image\/(png|jpe?g|gif|webp|svg\+xml)$/.test(m) || ["png", "jpg", "jpeg", "gif", "webp"].includes(e)) return "image";
  // CHANGED: Excel / CSV and Word open in the viewer too
  if (m.includes("spreadsheetml") || ["xlsx", "xlsm", "csv", "tsv"].includes(e) || m === "text/csv") return "sheet";
  if (m.includes("wordprocessingml") || e === "docx") return "doc";
  if (/^text\/(plain|markdown)/.test(m) || ["txt", "md", "json", "log"].includes(e) || m === "application/json") return "text";
  return null;
}

export const DECK_ACCEPT = ".pdf,.pptx,.ppt,.key,application/pdf,application/vnd.openxmlformats-officedocument.presentationml.presentation,application/vnd.ms-powerpoint";

/** Mime from the extension when the browser leaves File.type empty (common for .pptx/.key). */
export function mimeFor(name: string, type?: string): string | undefined {
  if (type) return type;
  const e = ext(name);
  return e === "pdf" ? "application/pdf" : e === "pptx" ? "application/vnd.openxmlformats-officedocument.presentationml.presentation" : e === "ppt" ? "application/vnd.ms-powerpoint" : e === "key" ? "application/x-iwork-keynote-sffkey" : undefined;
}

/** Pitch decks for a company, newest first. */
export function decksForCompany(d: AppData, companyId: string): StoredFile[] {
  return Object.values(d.files ?? {}).filter((f) => f.companyId === companyId && f.tag === "deck").sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** Open the in-app viewer from anywhere (PreviewHost in App listens). */
export const openPreview = (f: StoredFile) => window.dispatchEvent(new CustomEvent("vcworklog:preview", { detail: f.id }));
