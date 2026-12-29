import { describe, expect, it } from "vitest";
import { parseMedia } from "../lib/media";

describe("parseMedia", () => {
  it("parses standard YouTube URLs", () => {
    expect(parseMedia("https://www.youtube.com/watch?v=dQw4w9WgXcQ")).toEqual({
      kind: "youtube",
      id: "dQw4w9WgXcQ",
    });
    expect(parseMedia("https://youtu.be/dQw4w9WgXcQ?t=42")).toEqual({
      kind: "youtube",
      id: "dQw4w9WgXcQ",
    });
    expect(parseMedia("https://youtube.com/shorts/dQw4w9WgXcQ")).toEqual({
      kind: "youtube",
      id: "dQw4w9WgXcQ",
    });
  });

  it("rejects malformed YouTube IDs and non-HTTP schemes", () => {
    expect(parseMedia("https://youtu.be/short")).toBeNull();
    expect(parseMedia("https://www.youtube.com/watch?v=bad")).toBeNull();
    expect(parseMedia("javascript:alert(1)")).toBeNull();
    expect(parseMedia("not-a-url")).toBeNull();
  });

  it("detects HLS, direct video files, and local P2P streams", () => {
    expect(parseMedia("https://cdn.example.com/live/stream.m3u8")).toEqual({ kind: "hls" });
    expect(parseMedia("https://cdn.example.com/movie.mp4")).toEqual({ kind: "file" });
    expect(parseMedia("local://movie.mp4")).toEqual({ kind: "local", name: "movie.mp4" });
    expect(parseMedia("local://")).toBeNull();
  });
});
