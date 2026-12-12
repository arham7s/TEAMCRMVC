import { getDownloads } from "../data/connect";

/**
 * Offer a file to the user. Inside claude.ai this goes through the viewer's
 * `downloads` capability (a confirmation prompt); elsewhere a normal browser
 * download is used.
 */
export async function saveFile(filename: string, data: string | ArrayBuffer, mime: string): Promise<"saved" | "declined" | "failed"> {
  const dl = await getDownloads();
  if (dl) {
    try { await dl.save({ filename, data }); return "saved"; }
    catch (e) { return (e as { code?: string })?.code === "declined" ? "declined" : "failed"; }
  }
  try {
    const blob = new Blob([data], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    return "saved";
  } catch { return "failed"; }
}
