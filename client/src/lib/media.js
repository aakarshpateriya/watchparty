// Works out what kind of link the host pasted.
// Returns { kind: "youtube", id } | { kind: "hls" } | { kind: "file" } | null (invalid)
export function parseMedia(raw) {
  let u;
  try {
    u = new URL(String(raw || "").trim());
  } catch {
    return null;
  }
  if (!/^https?:$/.test(u.protocol)) return null;

  const host = u.hostname.replace(/^www\./, "").replace(/^m\./, "");

  if (host === "youtu.be") {
    const id = u.pathname.slice(1).slice(0, 11);
    return id ? { kind: "youtube", id } : null;
  }
  if (host.endsWith("youtube.com")) {
    let id = null;
    if (u.pathname === "/watch") id = u.searchParams.get("v");
    else {
      const m = u.pathname.match(/^\/(embed|shorts|live)\/([\w-]{11})/);
      if (m) id = m[2];
    }
    return id ? { kind: "youtube", id } : null;
  }

  if (u.pathname.toLowerCase().endsWith(".m3u8")) return { kind: "hls" };
  return { kind: "file" }; // .mp4, .webm, or a link with no extension: we just try it
}