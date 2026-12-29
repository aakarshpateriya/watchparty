import { describe, expect, it } from "vitest";
import { srtToVtt } from "../lib/subtitles";

describe("srtToVtt", () => {
  it("converts SRT timestamps and prepends WEBVTT header", () => {
    const srt = "1\r\n00:00:01,250 --> 00:00:04,500\r\nHello world\r\n";
    const vtt = srtToVtt(srt);
    expect(vtt).toBe("WEBVTT\n\n1\n00:00:01.250 --> 00:00:04.500\nHello world\n");
  });
});
