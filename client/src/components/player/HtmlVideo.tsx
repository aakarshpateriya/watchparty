import { useEffect, useRef } from "react";
import { makeVideoEngine, type PlayerEngine } from "./engines";

interface CapturableVideo extends HTMLVideoElement {
  captureStream?: (frameRate?: number) => MediaStream;
  mozCaptureStream?: (frameRate?: number) => MediaStream;
}

interface HtmlVideoProps {
  src: string;
  subtitleUrl?: string;
  isHls: boolean;
  remoteStream?: MediaStream | null;
  onCaptureStream?: (stream: MediaStream | null) => void;
  onEngine: (engine: PlayerEngine | null) => void;
  onError: (message: string) => void;
  onEnded?: () => void;
}

export default function HtmlVideo({
  src,
  subtitleUrl,
  isHls,
  remoteStream,
  onCaptureStream,
  onEngine,
  onError,
  onEnded,
}: HtmlVideoProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const video = videoRef.current as CapturableVideo | null;
    if (!video) return;

    if (remoteStream !== undefined) {
      if (remoteStream) {
        video.srcObject = remoteStream;
        void video.play().catch(() => {});
        onEngine(makeVideoEngine(video, true));
      } else {
        video.srcObject = null;
        onEngine(null);
      }
      return () => {
        onEngine(null);
        video.srcObject = null;
      };
    }

    let hls: { destroy: () => void } | null = null;
    let dead = false;
    let captured = false;

    const tryCapture = () => {
      if (dead || captured || !onCaptureStream) return;
      const captureFn = video.captureStream ?? video.mozCaptureStream;
      if (typeof captureFn === "function") {
        captured = true;
        onCaptureStream(captureFn.call(video, 24));
      }
    };

    const register = () => {
      if (!dead) onEngine(makeVideoEngine(video));
    };

    if (onCaptureStream) {
      video.addEventListener("loadedmetadata", tryCapture);
      video.addEventListener("canplay", tryCapture);
    }

    void (async () => {
      if (isHls && !video.canPlayType("application/vnd.apple.mpegurl")) {
        const { default: Hls } = await import("hls.js");
        if (dead) return;
        if (!Hls.isSupported()) {
          onError("This browser can't play HLS streams.");
          return;
        }
        const instance = new Hls();
        hls = instance;
        instance.on(Hls.Events.MANIFEST_PARSED, register);
        instance.on(Hls.Events.ERROR, (_event, data) => {
          if (data.fatal) onError("Couldn't load this stream.");
        });
        instance.loadSource(src);
        instance.attachMedia(video);
      } else {
        video.src = src;
        register();
      }
    })();

    return () => {
      dead = true;
      if (onCaptureStream) {
        video.removeEventListener("loadedmetadata", tryCapture);
        video.removeEventListener("canplay", tryCapture);
        onCaptureStream(null);
      }
      onEngine(null);
      hls?.destroy();
      video.pause();
      video.removeAttribute("src");
    };
  }, [src, isHls, remoteStream, onCaptureStream, onEngine, onError]);

  return (
    <video
      ref={videoRef}
      autoPlay={Boolean(remoteStream)}
      playsInline
      preload="auto"
      crossOrigin={subtitleUrl ? "anonymous" : undefined}
      onEnded={onEnded}
      onError={(e) => {
        if (remoteStream) return;
        const code = e.currentTarget.error?.code;
        if (code === MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED || code === MediaError.MEDIA_ERR_DECODE) {
          onError(
            "Your browser couldn't decode this video/audio codec (common with HEVC/AC-3 MKV or AVI files). Try an H.264/AAC .mp4 or .webm file, or open in Chrome/Edge."
          );
        } else {
          onError(
            "Couldn't play this link. Try a direct video link (.mp4 / .webm / .m3u8) or YouTube."
          );
        }
      }}
    >
      {subtitleUrl && (
        <track kind="subtitles" src={subtitleUrl} srcLang="en" label="Subtitles" default />
      )}
    </video>
  );
}
