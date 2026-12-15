import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Play, Pause, Volume2, VolumeX, Maximize, Minimize, X, RefreshCw } from "lucide-react";
import { parseMedia } from "../lib/media";

/* ============ Engines: one tiny common API over <video> and YouTube ============ */

const makeVideoEngine = (v) => ({
  play: () => v.play(),
  pause: () => v.pause(),
  seek: (t) => { v.currentTime = t; },
  getTime: () => v.currentTime || 0,
  getDuration: () => (Number.isFinite(v.duration) ? v.duration : 0),
  isPlaying: () => !v.paused && !v.ended,
  setVolume: (x) => { v.volume = x; },
  setMuted: (m) => { v.muted = m; },
});

function HtmlVideo({ src, isHls, onEngine, onError }) {
  const ref = useRef(null);

  useEffect(() => {
    const v = ref.current;
    let hls = null;
    let dead = false;
    const register = () => { if (!dead) onEngine(makeVideoEngine(v)); };

    (async () => {
      if (isHls && !v.canPlayType("application/vnd.apple.mpegurl")) {
        const { default: Hls } = await import("hls.js");
        if (dead) return;
        if (!Hls.isSupported()) return onError("This browser can't play HLS streams.");
        hls = new Hls();
        hls.on(Hls.Events.MANIFEST_PARSED, register);
        hls.on(Hls.Events.ERROR, (_, d) => d.fatal && onError("Couldn't load this stream."));
        hls.loadSource(src);
        hls.attachMedia(v);
      } else {
        v.src = src;
        register();
      }
    })();

    return () => {
      dead = true;
      onEngine(null);
      hls?.destroy();
      v.pause();
      v.removeAttribute("src");
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src, isHls]);

  return (
    <video
      ref={ref}
      playsInline
      preload="auto"
      onError={() => onError("Couldn't play this link. Try a direct video link (.mp4 / .webm / .m3u8) or YouTube.")}
    />
  );
}

let ytPromise;
function loadYT() {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (!ytPromise) {
    ytPromise = new Promise((resolve) => {
      const prev = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => { prev?.(); resolve(window.YT); };
      const s = document.createElement("script");
      s.src = "https://www.youtube.com/iframe_api";
      document.head.appendChild(s);
    });
  }
  return ytPromise;
}

function YouTube({ videoId, onEngine, onError }) {
  const holder = useRef(null);

  useEffect(() => {
    let player = null;
    let dead = false;

    loadYT().then((YT) => {
      if (dead) return;
      const mount = document.createElement("div");
      holder.current.appendChild(mount);
      player = new YT.Player(mount, {
        videoId,
        playerVars: { controls: 0, disablekb: 1, rel: 0, modestbranding: 1, playsinline: 1, fs: 0, iv_load_policy: 3 },
        events: {
          onReady: () => {
            if (dead) return;
            onEngine({
              play: () => { player.playVideo(); return Promise.resolve(); },
              pause: () => player.pauseVideo(),
              seek: (t) => player.seekTo(t, true),
              getTime: () => player.getCurrentTime?.() || 0,
              getDuration: () => player.getDuration?.() || 0,
              isPlaying: () => [1, 3].includes(player.getPlayerState?.()), // playing or buffering
              setVolume: (x) => player.setVolume(Math.round(x * 100)),
              setMuted: (m) => (m ? player.mute() : player.unMute()),
            });
          },
          onError: () => onError("YouTube wouldn't play this video (the owner may have disabled embedding)."),
        },
      });
    });

    return () => {
      dead = true;
      onEngine(null);
      try { player?.destroy(); } catch { /* ignore */ }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [videoId]);

  return <div className="yt-holder" ref={holder} />;
}

/* ============ The player with the custom control bar ============ */

const fmt = (s) => {
  s = Math.max(0, Math.floor(s || 0));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return (h ? `${h}:${String(m).padStart(2, "0")}` : `${m}`) + `:${String(sec).padStart(2, "0")}`;
};

export default function Player({ watch, isHost, canControl, onControl, onSync, onClose }) {
  const media = useMemo(() => parseMedia(watch.url), [watch.url]);
  const engineRef = useRef(null);
  const pendingRef = useRef(null);
  const wantRef = useRef(false);
  const wrapRef = useRef(null);
  const driverRef = useRef(false);       // true = I was the last one to press play/pause/seek
  const lastRemoteRef = useRef(Date.now());

  const [ready, setReady] = useState(false);
  const [err, setErr] = useState(media ? "" : "That link isn't valid.");
  const [blocked, setBlocked] = useState(false);
  const [ui, setUi] = useState({ playing: false, time: 0, dur: 0 });
  const [scrub, setScrub] = useState(null);
  const [vol, setVol] = useState(1);
  const [muted, setMuted] = useState(false);
  const [isFs, setIsFs] = useState(false);

  /* Bring this player to the given { playing, time } */
  const apply = useCallback((s) => {
    const e = engineRef.current;
    if (!e) { pendingRef.current = s; return; }
    pendingRef.current = null;
    wantRef.current = s.playing;
    if (Math.abs(e.getTime() - s.time) > (s.playing ? 1.2 : 0.3)) e.seek(s.time);
    if (s.playing && !e.isPlaying()) {
      Promise.resolve(e.play()).catch(() => setBlocked(true));
      setTimeout(() => {
        if (engineRef.current === e && wantRef.current && !e.isPlaying()) setBlocked(true);
      }, 2500);
    } else if (!s.playing && e.isPlaying()) {
      e.pause();
    }
  }, []);

  const handleEngine = useCallback((e) => {
    engineRef.current = e;
    setReady(!!e);
    if (e && pendingRef.current) apply(pendingRef.current);
  }, [apply]);

  const handleError = useCallback((m) => setErr(m), []);

  // EVERYONE follows updates from whoever controls (the server never echoes to the sender)
  useEffect(() => {
    driverRef.current = false;
    lastRemoteRef.current = Date.now();
    apply(watch);
  }, [watch, apply]);

  // UI polling
  useEffect(() => {
    const id = setInterval(() => {
      const e = engineRef.current;
      if (!e) return;
      const playing = e.isPlaying();
      setUi({ playing, time: e.getTime(), dur: e.getDuration() });
      if (playing) setBlocked((b) => (b ? false : b));
    }, 250);
    return () => clearInterval(id);
  }, []);

  // Heartbeat from whoever last pressed a button (host takes over if it's been quiet)
  useEffect(() => {
    if (!canControl) return;
    const id = setInterval(() => {
      const e = engineRef.current;
      if (!e || !e.isPlaying()) return;
      const quiet = Date.now() - lastRemoteRef.current > 6000;
      if (driverRef.current || (isHost && quiet)) onControl(true, e.getTime());
    }, 4000);
    return () => clearInterval(id);
  }, [canControl, isHost, onControl]);

  useEffect(() => {
    const f = () => setIsFs(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", f);
    return () => document.removeEventListener("fullscreenchange", f);
  }, []);

  /* Actions for host + allowed controllers */
  const doPlay = () => {
    const e = engineRef.current;
    if (!e) return;
    driverRef.current = true;
    wantRef.current = true;
    e.play();
    onControl(true, e.getTime());
  };
  const doPause = () => {
    const e = engineRef.current;
    if (!e) return;
    driverRef.current = true;
    wantRef.current = false;
    e.pause();
    onControl(false, e.getTime());
  };
  const doToggle = () => (ui.playing ? doPause() : doPlay());
  const commitSeek = () => {
    if (scrub == null) return;
    const e = engineRef.current;
    if (e) {
      driverRef.current = true;
      e.seek(scrub);
      onControl(wantRef.current || e.isPlaying(), scrub);
    }
    setScrub(null);
  };

  /* Anyone: re-sync with the room */
  const resync = async () => {
    const s = await onSync();
    if (s) {
      setBlocked(false);
      apply(s);
    }
  };

  const changeVol = (x) => {
    setVol(x);
    setMuted(x === 0);
    engineRef.current?.setVolume(x);
    engineRef.current?.setMuted(x === 0);
  };
  const toggleMute = () => {
    const m = !muted;
    setMuted(m);
    engineRef.current?.setMuted(m);
  };
  const toggleFs = () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else wrapRef.current?.requestFullscreen?.();
  };

  const shownTime = scrub ?? ui.time;
  const pct = ui.dur ? Math.min(100, (shownTime / ui.dur) * 100) : 0;

  return (
    <div className="player" ref={wrapRef}>
      <div className="player-screen">
        {media?.kind === "youtube" && (
          <YouTube videoId={media.id} onEngine={handleEngine} onError={handleError} />
        )}
        {(media?.kind === "file" || media?.kind === "hls") && (
          <HtmlVideo src={watch.url} isHls={media.kind === "hls"} onEngine={handleEngine} onError={handleError} />
        )}

        <div className="shield" onClick={canControl ? doToggle : undefined} onDoubleClick={toggleFs} />

        {!ready && !err && (
          <div className="player-msg"><div className="spinner" /><span>Loading movie…</span></div>
        )}
        {err && (
          <div className="player-msg">
            <strong>Can't play this</strong>
            <span>{err}</span>
            {isHost && <button className="btn-ghost" onClick={onClose}>Choose another link</button>}
          </div>
        )}
        {blocked && !err && (
          <div className="player-msg">
            <button className="btn-primary join-play" onClick={resync}>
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

        <span className="time">{fmt(shownTime)} / {fmt(ui.dur)}</span>

        <input
          className="seek"
          type="range"
          min={0}
          max={ui.dur || 1}
          step={0.1}
          value={shownTime}
          disabled={!canControl}
          style={{ "--p": `${pct}%` }}
          onChange={(e) => setScrub(parseFloat(e.target.value))}
          onPointerUp={commitSeek}
          onKeyUp={commitSeek}
        />

        <button className="pbtn" onClick={toggleMute} title="Mute">
          {muted || vol === 0 ? <VolumeX size={18} /> : <Volume2 size={18} />}
        </button>
        <input
          className="vol"
          type="range"
          min={0}
          max={1}
          step={0.05}
          value={muted ? 0 : vol}
          style={{ "--p": `${(muted ? 0 : vol) * 100}%` }}
          onChange={(e) => changeVol(parseFloat(e.target.value))}
        />

        <button className="pbtn" onClick={resync} title="Re-sync with the room">
          <RefreshCw size={17} />
        </button>
        <button className="pbtn" onClick={toggleFs} title="Fullscreen">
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