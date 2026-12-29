import { useEffect, useState } from "react";

const SPEAKING_THRESHOLD = 18;

export function useVoiceActivity(stream: MediaStream | null, enabled: boolean): boolean {
  const [speaking, setSpeaking] = useState(false);

  useEffect(() => {
    const audioTrack = stream?.getAudioTracks()[0];
    if (!stream || !audioTrack || !enabled || typeof AudioContext === "undefined") {
      return;
    }

    let ctx: AudioContext | null = null;
    let rafId = 0;

    try {
      ctx = new AudioContext();
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);

      const data = new Uint8Array(analyser.frequencyBinCount);
      let lastCheck = 0;

      const tick = (now: number) => {
        if (now - lastCheck > 120) {
          lastCheck = now;
          analyser.getByteFrequencyData(data);
          let sum = 0;
          for (let i = 0; i < data.length; i += 1) {
            sum += data[i];
          }
          const avg = sum / data.length;
          setSpeaking(avg > SPEAKING_THRESHOLD);
        }
        rafId = requestAnimationFrame(tick);
      };

      rafId = requestAnimationFrame(tick);
    } catch {
      return;
    }

    return () => {
      cancelAnimationFrame(rafId);
      setSpeaking(false);
      void ctx?.close().catch(() => {});
    };
  }, [stream, enabled]);

  return enabled && speaking;
}
