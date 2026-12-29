import { useEffect, useRef } from "react";
import type { PlayerEngine } from "./engines";

interface YTPlayerInstance {
  playVideo: () => void;
  pauseVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead: boolean) => void;
  getCurrentTime?: () => number;
  getDuration?: () => number;
  getPlayerState?: () => number;
  setVolume: (volume: number) => void;
  mute: () => void;
  unMute: () => void;
  setPlaybackRate?: (rate: number) => void;
  getPlaybackRate?: () => number;
  destroy: () => void;
}

interface YTGlobal {
  Player: new (
    el: HTMLElement,
    options: {
      videoId: string;
      playerVars: Record<string, number>;
      events: {
        onReady: () => void;
        onStateChange?: (e: { data: number }) => void;
        onError: () => void;
      };
    }
  ) => YTPlayerInstance;
}

declare global {
  interface Window {
    YT?: YTGlobal;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let ytPromise: Promise<YTGlobal> | null = null;

function loadYouTubeApi(): Promise<YTGlobal> {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (!ytPromise) {
    ytPromise = new Promise<YTGlobal>((resolve, reject) => {
      const prev = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => {
        prev?.();
        if (window.YT) resolve(window.YT);
        else reject(new Error("YouTube API failed to initialize."));
      };
      const script = document.createElement("script");
      script.src = "https://www.youtube.com/iframe_api";
      script.onerror = () => {
        ytPromise = null;
        reject(new Error("Could not load the YouTube player. Check your connection or adblocker."));
      };
      document.head.appendChild(script);
    });
  }
  return ytPromise;
}

interface YouTubePlayerProps {
  videoId: string;
  onEngine: (engine: PlayerEngine | null) => void;
  onError: (message: string) => void;
  onEnded?: () => void;
}

export default function YouTubePlayer({
  videoId,
  onEngine,
  onError,
  onEnded,
}: YouTubePlayerProps) {
  const holderRef = useRef<HTMLDivElement | null>(null);
  const onEndedRef = useRef(onEnded);

  useEffect(() => {
    onEndedRef.current = onEnded;
  }, [onEnded]);

  useEffect(() => {
    let player: YTPlayerInstance | null = null;
    let dead = false;

    loadYouTubeApi()
      .then((YT) => {
        if (dead || !holderRef.current) return;
        const mount = document.createElement("div");
        holderRef.current.appendChild(mount);
        player = new YT.Player(mount, {
          videoId,
          playerVars: {
            controls: 0,
            disablekb: 1,
            rel: 0,
            modestbranding: 1,
            playsinline: 1,
            fs: 0,
            iv_load_policy: 3,
          },
          events: {
            onReady: () => {
              if (dead || !player) return;
              const p = player;
              onEngine({
                play: () => {
                  p.playVideo();
                  return Promise.resolve();
                },
                pause: () => p.pauseVideo(),
                seek: (t) => p.seekTo(t, true),
                getTime: () => p.getCurrentTime?.() ?? 0,
                getDuration: () => p.getDuration?.() ?? 0,
                isPlaying: () => [1, 3].includes(p.getPlayerState?.() ?? -1),
                setVolume: (x) => p.setVolume(Math.round(x * 100)),
                setMuted: (m) => (m ? p.mute() : p.unMute()),
                setRate: (r) => p.setPlaybackRate?.(r),
                getRate: () => p.getPlaybackRate?.() ?? 1,
              });
            },
            onStateChange: (e) => {
              if (e.data === 0) onEndedRef.current?.();
            },
            onError: () =>
              onError("YouTube wouldn't play this video (the owner may have disabled embedding)."),
          },
        });
      })
      .catch((err: unknown) => {
        if (!dead) {
          onError(err instanceof Error ? err.message : "Failed to load YouTube player.");
        }
      });

    return () => {
      dead = true;
      onEngine(null);
      try {
        player?.destroy();
      } catch {
        // Ignore teardown errors if iframe was already unmounted
      }
    };
  }, [videoId, onEngine, onError]);

  return <div className="yt-holder" ref={holderRef} />;
}
