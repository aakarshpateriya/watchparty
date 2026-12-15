import { useCallback, useEffect, useRef, useState } from "react";
import { socket } from "../socket";

const RTC_CONFIG = {
  iceServers: [{ urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] }],
};

async function getMedia() {
  try {
    return await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } },
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
  } catch (err) {
    // camera failed -> try audio only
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
  const [peers, setPeers] = useState({}); // id -> { id, name, stream }
  const [hostId, setHostId] = useState(null);
  const [selfId, setSelfId] = useState(null);
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(true);
  const localRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    let local = null;
    const pcs = new Map();
    const queues = new Map();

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
      const pc = new RTCPeerConnection(RTC_CONFIG);
      pcs.set(id, pc);
      local.getTracks().forEach((t) => pc.addTrack(t, local));
      pc.onicecandidate = (e) => {
        if (e.candidate) socket.emit("signal", { to: id, data: { candidate: e.candidate } });
      };
      pc.ontrack = (e) => upsertPeer(id, { stream: e.streams[0] });
      return pc;
    };

    // The newcomer calls every person already in the room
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

    // Process signals per peer one at a time so ICE never beats the offer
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
    const onDisconnect = () => !cancelled && setStatus("reconnecting");

    const join = () => {
      // fresh start on every (re)connect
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
        local = await getMedia();
        if (cancelled) {
          local.getTracks().forEach((t) => t.stop());
          return;
        }
        localRef.current = local;
        setLocalStream(local);
        setCamOn(local.getVideoTracks().length > 0);
        setMicOn(local.getAudioTracks().length > 0);

        socket.on("signal", onSignal);
        socket.on("peer:joined", onPeerJoined);
        socket.on("peer:left", onPeerLeft);
        socket.on("host:changed", onHostChanged);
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
      socket.off("signal", onSignal);
      socket.off("peer:joined", onPeerJoined);
      socket.off("peer:left", onPeerLeft);
      socket.off("host:changed", onHostChanged);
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

  const toggleMic = useCallback(() => {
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

  return { status, error, localStream, peers, hostId, selfId, micOn, camOn, toggleMic, toggleCam };
}