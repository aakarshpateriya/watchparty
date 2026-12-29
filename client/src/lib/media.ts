export type ParsedMedia =
  | { kind: "youtube"; id: string }
  | { kind: "hls" }
  | { kind: "file" }
  | { kind: "local"; name: string };

const YOUTUBE_ID_RE = /^[\w-]{11}$/;

export function parseMedia(raw: string): ParsedMedia | null {
  const trimmed = String(raw || "").trim();
  if (trimmed.startsWith("local://")) {
    const name = trimmed.slice("local://".length).trim();
    return name ? { kind: "local", name } : null;
  }

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return null;
  }

  const host = url.hostname.replace(/^www\./, "").replace(/^m\./, "");

  if (host === "youtu.be") {
    const candidate = url.pathname.slice(1).split("/")[0] ?? "";
    return YOUTUBE_ID_RE.test(candidate) ? { kind: "youtube", id: candidate } : null;
  }

  if (host === "youtube.com" || host.endsWith(".youtube.com")) {
    let id: string | null = null;
    if (url.pathname === "/watch") {
      id = url.searchParams.get("v");
    } else {
      const match = url.pathname.match(/^\/(embed|shorts|live)\/([\w-]{11})/);
      if (match) id = match[2];
    }
    return id && YOUTUBE_ID_RE.test(id) ? { kind: "youtube", id } : null;
  }

  if (url.pathname.toLowerCase().endsWith(".m3u8")) {
    return { kind: "hls" };
  }

  return { kind: "file" };
}
