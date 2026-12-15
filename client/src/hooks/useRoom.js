import { useCallback, useEffect, useRef, useState } from "react";
import { socket } from "../socket";
import { SERVER_URL } from "../config";

const RTC_CONFIG = {
  iceServers: [{ urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] }],
};

async function fetchRtcConfig() {
  try {
    const r = await fetch(`${SERVER_URL}/api/ice`, { signal: AbortSignal.timeout(5000) });
    const { iceServers } = await r.json();
    return iceServers?.length ? { iceServers } : RTC_CONFIG;
  } catch {
    return RTC_CONFIG;
  }
}

async function getMedia() {
  try {
    return await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } },
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
  } catch (err) {
    try {
      return await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      throw err;
    }
  }
}

export function useRoom(code, name) {
  const [status, setStatus] = useState("joining"); // joining | joined | reconnecting | error
  const [error, setError] = useState("");
  const [localStream, setLocalStream] = useState(null);
  const [peers, setPeers] = useState({});
  const [hostId, setHostId] = useState(null);
  const [selfId, setSelfId] = useState(null);
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(true);
  const [watch, setWatch] = useState(null); // { url, playing, time } | null
  const [controllers, setControllers] = useState([]); // socket ids allowed to control playback
  const [talking, setTalking] = useState(false); // push-to-talk is being held

  const localRef = useRef(null);
  const applyQualityRef = useRef(null);
  const watchingRef = useRef(false);
  const micBeforeRef = useRef(true);
  const releaseTimer = useRef(null);

  useEffect(() => {
    let cancelled = false;
    let local = null;
    let rtcConfig = RTC_CONFIG;
    const pcs = new Map();
    const queues = new Map();

    // While a movie plays, send smaller camera video so CPU + upload stay free for audio
    const applyQuality = () => {
      const watching = watchingRef.current;
      pcs.forEach((pc) => {
        pc.getSenders().forEach((sender) => {
          if (!sender.track) return;
          try {
            const params = sender.getParameters();
            if (!params.encodings?.length) params.encodings = [{}];
            const enc = params.encodings[0];
            if (sender.track.kind === "video") {
              enc.maxBitrate = watching ? 150_000 : 1_200_000;
              enc.maxFramerate = watching ? 15 : 30;
              enc.scaleResolutionDownBy = watching ? 2 : 1;
              enc.priority = watching ? "low" : "medium";
              enc.networkPriority = watching ? "low" : "medium";
            } else {
              enc.priority = "high";
              enc.networkPriority = "high";
            }
            sender.setParameters(params).catch(() => {});
          } catch {
            /* browser doesn't support this, ignore */
          }
        });
      });
    };
    applyQualityRef.current = applyQuality;

    const upsertPeer = (id, patch) =>
      setPeers((prev) => ({ ...prev, [id]: { id, name: "Guest", stream: null, ...prev[id], ...patch } }));

    const dropPeer = (id) => {
      pcs.get(id)?.close();
      pcs.delete(id);
      queues.delete(id);
      setPeers((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
    };

    const makePC = (id) => {
      const pc = new RTCPeerConnection(rtcConfig);
      pcs.set(id, pc);
      local.getTracks().forEach((t) => pc.addTrack(t, local));
      pc.onicecandidate = (e) => {
        if (e.candidate) socket.emit("signal", { to: id, data: { candidate: e.candidate } });
      };
      pc.ontrack = (e) => upsertPeer(id, { stream: e.streams[0] });
      pc.onconnectionstatechange = () => {
        if (pc.connectionState === "connected") applyQuality();
      };
      return pc;
    };

    const callPeer = async (id) => {
      const pc = makePC(id);
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      socket.emit("signal", { to: id, data: { description: pc.localDescription } });
    };

    const handleSignal = async ({ from, data }) => {
      let pc = pcs.get(from);
      if (data.description) {
        if (!pc) pc = makePC(from);
        await pc.setRemoteDescription(data.description);
        if (data.description.type === "offer") {
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          socket.emit("signal", { to: from, data: { description: pc.localDescription } });
        }
      } else if (data.candidate && pc) {
        await pc.addIceCandidate(data.candidate).catch(() => {});
      }
    };

    const onSignal = (msg) => {
      const prev = queues.get(msg.from) || Promise.resolve();
      queues.set(
        msg.from,
        prev.then(() => handleSignal(msg)).catch((e) => console.warn("signal error", e))
      );
    };

    const onPeerJoined = ({ id, name }) => upsertPeer(id, { name });
    const onPeerLeft = ({ id }) => dropPeer(id);
    const onHostChanged = ({ hostId }) => setHostId(hostId);
    const onWatch = (s) => setWatch(s ? { ...s } : null);
    const onPerm = ({ controllers }) => setControllers(controllers || []);
    const onDisconnect = () => !cancelled && setStatus("reconnecting");

    const join = () => {
      pcs.forEach((pc) => pc.close());
      pcs.clear();
      queues.clear();
      setPeers({});

      socket.emit("room:join", { code, name }, (res) => {
        if (cancelled) return;
        if (!res.ok) {
          setError(res.error);
          setStatus("error");
          return;
        }
        setSelfId(res.selfId);
        setHostId(res.hostId);
        setWatch(res.watch ? { ...res.watch } : null);
        setControllers(res.controllers || []);
        res.peers.forEach((p) => upsertPeer(p.id, { name: p.name }));
        setStatus("joined");
        res.peers.forEach((p) => callPeer(p.id).catch((e) => console.warn("call error", e)));
      });
    };

    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error("Camera access needs HTTPS (or localhost). Open the app via localhost or an https link.");
        }
        rtcConfig = await fetchRtcConfig();
        local = await getMedia();
        if (cancelled) {
          local.getTracks().forEach((t) => t.stop());
          return;
        }
        local.getAudioTracks().forEach((t) => { t.contentHint = "speech"; });
        localRef.current = local;
        setLocalStream(local);
        setCamOn(local.getVideoTracks().length > 0);
        setMicOn(local.getAudioTracks().length > 0);

        socket.on("signal", onSignal);
        socket.on("peer:joined", onPeerJoined);
        socket.on("peer:left", onPeerLeft);
        socket.on("host:changed", onHostChanged);
        socket.on("watch:update", onWatch);
        socket.on("perm:update", onPerm);
        socket.on("disconnect", onDisconnect);
        socket.on("connect", join);
        socket.on("connect_error", () => {
          if (!cancelled) {
            setError("Can't reach the server. Is it running on port 4000?");
            setStatus("error");
          }
        });
        socket.connect();
      } catch (err) {
        if (cancelled) return;
        setError(
          err?.name === "NotAllowedError"
            ? "Camera/microphone permission was blocked. Allow access in your browser and try again."
            : err?.message || "Could not access camera or microphone."
        );
        setStatus("error");
      }
    })();

    return () => {
      cancelled = true;
      applyQualityRef.current = null;
      socket.off("signal", onSignal);
      socket.off("peer:joined", onPeerJoined);
      socket.off("peer:left", onPeerLeft);
      socket.off("host:changed", onHostChanged);
      socket.off("watch:update", onWatch);
      socket.off("perm:update", onPerm);
      socket.off("disconnect", onDisconnect);
      socket.off("connect", join);
      socket.off("connect_error");
      socket.disconnect();
      pcs.forEach((pc) => pc.close());
      pcs.clear();
      local?.getTracks().forEach((t) => t.stop());
      localRef.current = null;
    };
  }, [code, name]);

  /* ----- Movie mode: mic goes silent, push-to-talk takes over ----- */
  const watching = !!watch;
  useEffect(() => {
    watchingRef.current = watching;
    applyQualityRef.current?.();

    const track = localStream?.getAudioTracks()[0];
    if (!track) return;
    clearTimeout(releaseTimer.current);
    if (watching) {
      micBeforeRef.current = track.enabled; // remember the normal mic state
      track.enabled = false;
      setMicOn(false);
    } else {
      track.enabled = micBeforeRef.current; // give it back after the movie
      setMicOn(track.enabled);
    }
    setTalking(false);
  }, [watching, localStream]);

  const pttStart = useCallback(() => {
    if (!watchingRef.current) return;
    const track = localRef.current?.getAudioTracks()[0];
    if (!track) return;
    clearTimeout(releaseTimer.current);
    track.enabled = true;
    setMicOn(true);
    setTalking(true);
  }, []);

  const pttEnd = useCallback(() => {
    clearTimeout(releaseTimer.current);
    // small tail so the last word isn't clipped
    releaseTimer.current = setTimeout(() => {
      if (!watchingRef.current) return;
      const track = localRef.current?.getAudioTracks()[0];
      if (!track) return;
      track.enabled = false;
      setMicOn(false);
      setTalking(false);
    }, 300);
  }, []);

  const toggleMic = useCallback(() => {
    if (watchingRef.current) return; // during a movie only push-to-talk works
    const t = localRef.current?.getAudioTracks()[0];
    if (!t) return;
    t.enabled = !t.enabled;
    setMicOn(t.enabled);
  }, []);

  const toggleCam = useCallback(() => {
    const t = localRef.current?.getVideoTracks()[0];
    if (!t) return;
    t.enabled = !t.enabled;
    setCamOn(t.enabled);
  }, []);

  /* ----- watch party + permissions ----- */
  const watchSet = useCallback((url) => socket.emit("watch:set", { url }), []);
  const watchControl = useCallback((playing, time) => socket.emit("watch:control", { playing, time }), []);
  const watchClose = useCallback(() => socket.emit("watch:close"), []);
  const watchSync = useCallback(
    () => new Promise((resolve) => socket.timeout(3000).emit("watch:sync", (err, s) => resolve(err ? null : s))),
    []
  );
  const watchHistory = useCallback(
    () => new Promise((resolve) => socket.timeout(3000).emit("watch:history", (err, rows) => resolve(err ? [] : rows || []))),
    []
  );
  const setPermission = useCallback((id, allowed) => socket.emit("perm:set", { id, allowed }), []);

  return {
    status, error, localStream, peers, hostId, selfId, micOn, camOn, toggleMic, toggleCam,
    watch, watchSet, watchControl, watchClose, watchSync, watchHistory,
    controllers, setPermission, talking, pttStart, pttEnd,
  };
}