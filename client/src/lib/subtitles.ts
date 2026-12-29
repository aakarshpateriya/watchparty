export function srtToVtt(srt: string): string {
  const normalized = srt.replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim();
  // Convert SRT comma timestamps (00:01:23,456) to WebVTT dot timestamps (00:01:23.456)
  const body = normalized.replace(
    /(\d{2}:\d{2}:\d{2}),(\d{3})/g,
    "$1.$2"
  );
  return `WEBVTT\n\n${body}\n`;
}

export async function createSubtitleObjectUrl(file: File): Promise<string> {
  const text = await file.text();
  const isSrt = file.name.toLowerCase().endsWith(".srt") || !text.trimStart().startsWith("WEBVTT");
  const vttContent = isSrt ? srtToVtt(text) : text;
  const blob = new Blob([vttContent], { type: "text/vtt" });
  return URL.createObjectURL(blob);
}
