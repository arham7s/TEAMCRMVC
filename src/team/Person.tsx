/** A teammate's mark: a small round dot with their first initial, in a soft colour that is always the same for that name. */
const HUES = [352, 22, 200, 262, 160, 40, 300, 190];
export function PersonDot({ name, size = 20 }: { name: string; size?: number }) {
  const n = (name || "?").trim();
  let h = 0;
  for (const ch of n.toLowerCase()) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const hue = HUES[h % HUES.length];
  return (
    <span className="pdot" aria-hidden="true" style={{ width: size, height: size, fontSize: Math.round(size * 0.5), ["--h" as string]: String(hue) }}>
      {n[0]?.toUpperCase()}
    </span>
  );
}
