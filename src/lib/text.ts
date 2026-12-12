export function uid(prefix = ""): string {
  const r = typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID().replace(/-/g, "").slice(0, 16)
    : Math.random().toString(36).slice(2) + Date.now().toString(36);
  return prefix + r;
}

/** Normalised key used to match company names ("Fingertip Pvt. Ltd" ~ "fingertip pvt ltd"). */
export function normName(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

export function cleanText(s: string | undefined): string | undefined {
  const t = (s ?? "").trim();
  return t ? t : undefined;
}

export function initials(name: string): string {
  const words = name.replace(/[^A-Za-z0-9 ]/g, " ").trim().split(/\s+/).filter(Boolean);
  if (!words.length) return "?";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

export function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function plural(n: number, one: string, many = one + "s"): string {
  return `${n} ${n === 1 ? one : many}`;
}

export function normaliseUrl(s: string | undefined): string | undefined {
  const t = cleanText(s);
  if (!t) return undefined;
  if (/^https?:\/\//i.test(t)) return t;
  return "https://" + t;
}
export function isLikelyUrl(s: string | undefined): boolean {
  const t = cleanText(s);
  if (!t) return true;
  return /^(https?:\/\/)?[\w-]+(\.[\w-]+)+(\/\S*)?$/i.test(t);
}

export function pctChange(cur: number, prev: number): number | null {
  if (!prev) return null;
  return Math.round(((cur - prev) / prev) * 100);
}

/** Case-insensitive match score for autocomplete: prefix > word-prefix > substring. */
export function matchScore(hay: string, needle: string): number {
  const h = hay.toLowerCase(), n = needle.toLowerCase().trim();
  if (!n) return 0;
  if (h === n) return 100;
  if (h.startsWith(n)) return 80;
  if (h.split(/[\s\-_.]+/).some((w) => w.startsWith(n))) return 60;
  if (h.includes(n)) return 40;
  return 0;
}
