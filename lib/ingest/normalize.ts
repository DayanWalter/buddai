/**
 * Derive a stable YouTube videoId from URL, bare ID, or transcript file path.
 * Examples:
 *   normalizeVideoId("https://www.youtube.com/watch?v=KhFlD54nQrY")
 *   normalizeVideoId("data/transcripts/KhFlD54nQrY.json")
 *   → "KhFlD54nQrY"
 */
export function normalizeVideoId(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) {
    throw new Error("normalizeVideoId: empty input");
  }

  if (/^[\w-]{11}$/.test(trimmed)) return trimmed;

  if (/^https?:\/\//i.test(trimmed) || trimmed.includes("youtu")) {
    const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    let url: URL;
    try {
      url = new URL(withScheme);
    } catch {
      throw new Error(`normalizeVideoId: unsupported URL "${input}"`);
    }
    const host = url.hostname.replace(/^www\./, "");
    if (
      host !== "youtube.com" &&
      host !== "m.youtube.com" &&
      host !== "music.youtube.com" &&
      host !== "youtu.be"
    ) {
      throw new Error(`normalizeVideoId: unsupported host "${host}"`);
    }
    const v = url.searchParams.get("v");
    if (v && /^[\w-]{11}$/.test(v)) return v;
    const parts = url.pathname.split("/").filter(Boolean);
    // /embed/ID, /shorts/ID, /live/ID, youtu.be/ID
    const fromPath = parts[parts.length - 1]?.replace(/\.(json|txt)$/i, "");
    if (fromPath && /^[\w-]{11}$/.test(fromPath)) return fromPath;
    throw new Error(`normalizeVideoId: could not extract video id from "${input}"`);
  }

  const base = trimmed.split(/[/\\]/).pop()!.replace(/\.(json|txt)$/i, "");
  if (/^[\w-]{11}$/.test(base)) return base;
  throw new Error(`normalizeVideoId: unsupported input "${input}"`);
}
