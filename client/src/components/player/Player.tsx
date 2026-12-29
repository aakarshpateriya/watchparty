import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Play, Pause, Volume2, VolumeX, Maximize, Minimize, X, RefreshCw, SkipForward, PictureInPicture2 } from "lucide-react";
import { parseMedia } from "../../lib/media";
import type { ReactionEvent, WatchState } from "../../types/room";
import ReactionsOverlay from "../ReactionsOverlay";
import type { PlayerEngine } from "./engines";
import HtmlVideo from "./HtmlVideo";
import YouTubePlayer from "./YouTubePlayer";

const PLAYBACK_RATES = [0.5, 1, 1.25, 1.5, 2];

const formatTime = (seconds: number): string => {
  const s = Math.max(0, Math.floor(seconds || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return (h ? `${h}:${String(m).padStart(2, "0")}` : `${m}`) + `:${String(sec).padStart(2, "0")}`;
};

interface PlayerProps {
  watch: WatchState;
  isHost: boolean;
  canControl: boolean;
  hasNext: boolean;
  duckAudio: boolean;
  localFileUrl?: string | null;
  localSubUrl?: string | null;
  remoteWatchStream?: MediaStream | null;
  reactions: ReactionEvent[];
  onControl: (playing: boolean, time: number, rate?: number) => void;
  onSync: () => Promise<WatchState | null>;
  onPublishWatchStream?: (stream: MediaStream | null) => void;
  onNext: () => void;
  onClose: () => void;
}

export default function Player({
  watch,
  isHost,
  canControl,
  hasNext,
  duckAudio,
  localFileUrl,
  localSubUrl,
  remoteWatchStream,
  reactions,
  onControl,
  onSync,
  onPublishWatchStream,
  onNext,
  onClose,
}: PlayerProps) {
  const media = useMemo(() => parseMedia(watch.url), [watch.url]);
  const engineRef = useRef<PlayerEngine | null>(null);
  const pendingRef = useRef<WatchState | null>(null);
  const wantRef = useRef(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const driverRef = useRef(false);
  const lastRemoteRef = useRef(0);

  const [ready, setReady] = useState(false);
  const [err, setErr] = useState(media ? "" : "That link isn't valid.");
  const [blocked, setBlocked] = useState(false);
  const [ui, setUi] = useState({ playing: false, time: 0, dur: 0, rate: 1 });
  const [scrub, setScrub] = useState<number | null>(null);
  const [vol, setVol] = useState(1);
  const [muted, setMuted] = useState(false);
  const [isFs, setIsFs] = useState(false);

  const apply = useCallback((state: WatchState) => {
    const engine = engineRef.current;
    if (!engine) {
      pendingRef.current = state;
      return;
    }
    pendingRef.current = null;
    wantRef.current = state.playing;

    if (state.rate && Math.abs(engine.getRate() - state.rate) > 0.05) {
      engine.setRate(state.rate);
    }

    if (Math.abs(engine.getTime() - state.time) > (state.playing ? 1.2 : 0.3)) {
      engine.seek(state.time);
    }
    if (state.playing && !engine.isPlaying()) {
      Promise.resolve(engine.play()).catch(() => setBlocked(true));
      setTimeout(() => {
        if (engineRef.current === engine && wantRef.current && !engine.isPlaying()) {
          setBlocked(true);
        }
      }, 2500);
    } else if (!state.playing && engine.isPlaying()) {
      engine.pause();
    }
  }, []);

  const handleEngine = useCallback(
    (engine: PlayerEngine | null) => {
      engineRef.current = engine;
      setReady(!!engine);
      if (engine && pendingRef.current) apply(pendingRef.current);
    },
    [apply]
  );

  const handleError = useCallback((message: string) => setErr(message), []);

  const handleEnded = useCallback(() => {
    if (canControl && hasNext) {
      onNext();
    }
  }, [canControl, hasNext, onNext]);

  useEffect(() => {
    driverRef.current = false;
    lastRemoteRef.current = Date.now();
    apply(watch);
  }, [watch, apply]);

  useEffect(() => {
    const id = setInterval(() => {
      const engine = engineRef.current;
      if (!engine) return;
      const playing = engine.isPlaying();
      setUi({
        playing,
        time: engine.getTime(),
        dur: engine.getDuration(),
        rate: engine.getRate(),
      });
      if (playing) setBlocked((b) => (b ? false : b));
    }, 250);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (!canControl) return;
    const id = setInterval(() => {
      const engine = engineRef.current;
      if (!engine || !engine.isPlaying()) return;
      const quiet = Date.now() - lastRemoteRef.current > 6000;
      if (driverRef.current || (isHost && quiet)) {
        onControl(true, engine.getTime(), engine.getRate());
      }
    }, 4000);
    return () => clearInterval(id);
  }, [canControl, isHost, onControl]);

  useEffect(() => {
    const onFsChange = () => setIsFs(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  // Audio ducking: lower movie volume to 30% while someone is speaking
  useEffect(() => {
    const targetVol = duckAudio ? vol * 0.3 : vol;
    engineRef.current?.setVolume(targetVol);
  }, [duckAudio, vol]);

  // Keyboard shortcuts: M (mute), F (fullscreen), Left/Right (seek 5s), Up/Down (volume)
  useEffect(() => {
    const isTyping = (target: EventTarget | null): boolean => {
      if (!(target instanceof HTMLElement)) return false;
      return (
        target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.tagName === "SELECT" ||
        target.isContentEditable
      );
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (isTyping(e.target)) return;
      const engine = engineRef.current;
      if (!engine) return;

      if (e.key === "m" || e.key === "M") {
        setMuted((prev) => {
          const next = !prev;
          engine.setMuted(next);
          return next;
        });
      } else if (e.key === "f" || e.key === "F") {
        if (document.fullscreenElement) void document.exitFullscreen();
        else void wrapRef.current?.requestFullscreen?.();
      } else if (e.key === "ArrowLeft" && canControl) {
        e.preventDefault();
        const nextTime = Math.max(0, engine.getTime() - 5);
        driverRef.current = true;
        engine.seek(nextTime);
        onControl(wantRef.current || engine.isPlaying(), nextTime, engine.getRate());
      } else if (e.key === "ArrowRight" && canControl) {
        e.preventDefault();
        const dur = engine.getDuration();
        const nextTime = dur > 0 ? Math.min(dur, engine.getTime() + 5) : engine.getTime() + 5;
        driverRef.current = true;
        engine.seek(nextTime);
        onControl(wantRef.current || engine.isPlaying(), nextTime, engine.getRate());
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setVol((prev) => {
          const next = Math.min(1, Math.round((prev + 0.1) * 100) / 100);
          setMuted(false);
          engine.setMuted(false);
          engine.setVolume(duckAudio ? next * 0.3 : next);
          return next;
        });
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setVol((prev) => {
          const next = Math.max(0, Math.round((prev - 0.1) * 100) / 100);
          setMuted(next === 0);
          engine.setMuted(next === 0);
          engine.setVolume(duckAudio ? next * 0.3 : next);
          return next;
        });
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [canControl, duckAudio, onControl]);

  const doPlay = () => {
    const engine = engineRef.current;
    if (!engine) return;
    driverRef.current = true;
    wantRef.current = true;
    void engine.play();
    onControl(true, engine.getTime(), engine.getRate());
  };

  const doPause = () => {
    const engine = engineRef.current;
    if (!engine) return;
    driverRef.current = true;
    wantRef.current = false;
    engine.pause();
    onControl(false, engine.getTime(), engine.getRate());
  };

  const doToggle = () => (ui.playing ? doPause() : doPlay());

  const commitSeek = () => {
    if (scrub === null) return;
    const engine = engineRef.current;
    if (engine) {
      driverRef.current = true;
      engine.seek(scrub);
      onControl(wantRef.current || engine.isPlaying(), scrub, engine.getRate());
    }
    setScrub(null);
  };

  const cycleRate = () => {
    const engine = engineRef.current;
    if (!engine || !canControl) return;
    const idx = PLAYBACK_RATES.indexOf(engine.getRate());
    const nextRate = PLAYBACK_RATES[(idx + 1) % PLAYBACK_RATES.length];
    driverRef.current = true;
    engine.setRate(nextRate);
    onControl(wantRef.current || engine.isPlaying(), engine.getTime(), nextRate);
  };

  const resync = async () => {
    const engine = engineRef.current;
    if (engine && wantRef.current && !engine.isPlaying()) {
      void Promise.resolve(engine.play()).catch(() => {});
    }
    setBlocked(false);
    const synced = await onSync();
    if (synced) apply(synced);
  };

  const changeVol = (value: number) => {
    setVol(value);
    setMuted(value === 0);
    engineRef.current?.setVolume(value);
    engineRef.current?.setMuted(value === 0);
  };

  const toggleMute = () => {
    const nextMuted = !muted;
    setMuted(nextMuted);
    engineRef.current?.setMuted(nextMuted);
  };

  const toggleFs = () => {
    if (document.fullscreenElement) {
      void document.exitFullscreen();
    } else {
      void wrapRef.current?.requestFullscreen?.();
    }
  };

  const shownTime = scrub ?? ui.time;
  const pct = ui.dur ? Math.min(100, (shownTime / ui.dur) * 100) : 0;

  return (
    <div className="player" ref={wrapRef}>
      <div className="player-screen">
        {media?.kind === "youtube" && (
          <YouTubePlayer
            videoId={media.id}
            onEngine={handleEngine}
            onError={handleError}
            onEnded={handleEnded}
          />
        )}
        {(media?.kind === "file" || media?.kind === "hls") && (
          <HtmlVideo
            src={watch.url}
            subtitleUrl={watch.subtitleUrl}
            isHls={media.kind === "hls"}
            onEngine={handleEngine}
            onError={handleError}
            onEnded={handleEnded}
          />
        )}
        {media?.kind === "local" && isHost && localFileUrl && (
          <HtmlVideo
            src={localFileUrl}
            subtitleUrl={localSubUrl ?? undefined}
            isHls={false}
            onCaptureStream={onPublishWatchStream}
            onEngine={handleEngine}
            onError={handleError}
            onEnded={handleEnded}
          />
        )}
        {media?.kind === "local" && !isHost && (
          <HtmlVideo
            src=""
            isHls={false}
            remoteStream={remoteWatchStream ?? null}
            onEngine={handleEngine}
            onError={handleError}
          />
        )}

        <div
          className="shield"
          onClick={canControl ? doToggle : undefined}
          onDoubleClick={toggleFs}
        />

        <ReactionsOverlay reactions={reactions} />

        {!ready && !err && (
          <div className="player-msg">
            <div className="spinner" />
            <span>Loading movie…</span>
          </div>
        )}
        {err && (
          <div className="player-msg">
            <strong>Can't play this</strong>
            <span>{err}</span>
            {isHost && (
              <button className="btn-ghost" onClick={onClose}>
                Choose another link
              </button>
            )}
          </div>
        )}
        {blocked && !err && (
          <div className="player-msg">
            <button className="btn-primary join-play" onClick={() => void resync()}>
              <Play size={18} /> Tap to join the movie
            </button>
          </div>
        )}
      </div>

      <div className="player-bar">
        <button
          className="pbtn main"
          onClick={doToggle}
          disabled={!canControl}
          title={canControl ? "Play / pause for everyone" : "Ask the host to give you control"}
        >
          {ui.playing ? <Pause size={18} /> : <Play size={18} />}
        </button>

        {canControl && hasNext && (
          <button className="pbtn" onClick={onNext} title="Play next in queue">
            <SkipForward size={17} />
          </button>
        )}

        <span className="time">
          {formatTime(shownTime)} / {formatTime(ui.dur)}
        </span>

        <input
          className="seek"
          type="range"
          aria-label="Seek timeline"
          min={0}
          max={ui.dur || 1}
          step={0.1}
          value={shownTime}
          disabled={!canControl}
          style={{ "--p": `${pct}%` } as CSSProperties}
          onChange={(e) => setScrub(parseFloat(e.target.value))}
          onPointerUp={commitSeek}
          onKeyUp={commitSeek}
        />

        <button
          className="pbtn rate-btn"
          onClick={cycleRate}
          disabled={!canControl}
          title="Playback speed"
        >
          {ui.rate}x
        </button>

        <button className="pbtn" onClick={toggleMute} title="Mute">
          {muted || vol === 0 ? <VolumeX size={18} /> : <Volume2 size={18} />}
        </button>
        <input
          className="vol"
          type="range"
          aria-label="Volume"
          min={0}
          max={1}
          step={0.05}
          value={muted ? 0 : vol}
          style={{ "--p": `${(muted ? 0 : vol) * 100}%` } as CSSProperties}
          onChange={(e) => changeVol(parseFloat(e.target.value))}
        />

        <button className="pbtn" onClick={() => void resync()} title="Re-sync with the room">
          <RefreshCw size={17} />
        </button>
        {media?.kind !== "youtube" && (
          <button
            className="pbtn"
            onClick={() => void engineRef.current?.requestPiP?.()}
            title="Picture-in-Picture"
          >
            <PictureInPicture2 size={17} />
          </button>
        )}
        <button className="pbtn" onClick={toggleFs} title="Fullscreen (F)">
          {isFs ? <Minimize size={18} /> : <Maximize size={18} />}
        </button>
        {isHost && (
          <button className="pbtn" onClick={onClose} title="Stop watching">
            <X size={18} />
          </button>
        )}
      </div>
    </div>
  );
}
