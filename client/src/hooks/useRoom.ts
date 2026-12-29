import { useCallback, useEffect, useRef, useState } from "react";
import { socket } from "../socket";
import {
  acquireLocalMedia,
  applySenderQuality,
  applyWatchStreamQuality,
  collectPeerStats,
  DEFAULT_RTC_CONFIG,
  fetchRtcConfig,
} from "../lib/webrtc";
import { createSubtitleObjectUrl } from "../lib/subtitles";
import type {
  ChatMessage,
  MediaPreferences,
  Peer,
  PeerStats,
  QueueItem,
  ReactionEvent,
  RoomJoinResponse,
  RoomStatus,
  WatchHistoryItem,
  WatchState,
} from "../types/room";

export function useRoom(code: string, name: string, prefs?: MediaPreferences) {
  const [status, setStatus] = useState<RoomStatus>("joining");
  const [error, setError] = useState("");
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [peers, setPeers] = useState<Record<string, Peer>>({});
  const [peerStats, setPeerStats] = useState<Record<string, PeerStats>>({});
  const [hostId, setHostId] = useState<string | null>(null);
  const [selfId, setSelfId] = useState<string | null>(null);
  const [locked, setLocked] = useState(false);
  const [micOn, setMicOn] = useState(prefs?.micOn ?? true);
  const [camOn, setCamOn] = useState(prefs?.camOn ?? true);
  const [screenSharing, setScreenSharing] = useState(false);
  const [screenStream, setScreenStream] = useState<MediaStream | null>(null);
  const [watch, setWatch] = useState<WatchState | null>(null);
  const [localFileUrl, setLocalFileUrl] = useState<string | null>(null);
  const [localSubUrl, setLocalSubUrl] = useState<string | null>(null);
  const [remoteWatchStream, setRemoteWatchStream] = useState<MediaStream | null>(null);
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [reactions, setReactions] = useState<ReactionEvent[]>([]);
  const [controllers, setControllers] = useState<string[]>([]);
  const [talking, setTalking] = useState(false);

  const localRef = useRef<MediaStream | null>(null);
  const screenRef = useRef<MediaStream | null>(null);
  const pcsRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const watchPcsRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const watchStreamRef = useRef<MediaStream | null>(null);
  const rtcConfigRef = useRef<RTCConfiguration>(DEFAULT_RTC_CONFIG);
  const peersRef = useRef<Record<string, Peer>>({});
  const localFileUrlRef = useRef<string | null>(null);
  const localSubUrlRef = useRef<string | null>(null);
  const applyQualityRef = useRef<(() => void) | null>(null);
  const watchingRef = useRef(false);
  const micBeforeRef = useRef(prefs?.micOn ?? true);
  const releaseTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const joinedOnceRef = useRef(false);
  const prefsRef = useRef(prefs);

  useEffect(() => {
    let cancelled = false;
    let local: MediaStream | null = null;
    let rtcConfig: RTCConfiguration = DEFAULT_RTC_CONFIG;
    const pcs = new Map<string, RTCPeerConnection>();
    pcsRef.current = pcs;
    const watchPcs = new Map<string, RTCPeerConnection>();
    watchPcsRef.current = watchPcs;
    const queues = new Map<string, Promise<void>>();
    const watchQueues = new Map<string, Promise<void>>();

    const applyQuality = () => applySenderQuality(pcs, watchingRef.current);
    applyQualityRef.current = applyQuality;

    const upsertPeer = (id: string, patch: Partial<Peer>) =>
      setPeers((prev) => {
        const base: Peer = prev[id] ?? {
          id,
          name: "Guest",
          stream: null,
          micOn: true,
          camOn: true,
          screenSharing: false,
        };
        const next = { ...prev, [id]: { ...base, ...patch } };
        peersRef.current = next;
        return next;
      });

    const dropPeer = (id: string) => {
      pcs.get(id)?.close();
      pcs.delete(id);
      queues.delete(id);
      watchPcs.get(id)?.close();
      watchPcs.delete(id);
      watchQueues.delete(id);
      setPeers((prev) => {
        const next = { ...prev };
        delete next[id];
        peersRef.current = next;
        return next;
      });
    };

    const makePC = (id: string): RTCPeerConnection => {
      const pc = new RTCPeerConnection(rtcConfig);
      pcs.set(id, pc);
      local?.getTracks().forEach((t) => pc.addTrack(t, local!));

      pc.onicecandidate = (e) => {
        if (e.candidate) {
          socket.emit("signal", { to: id, data: { candidate: e.candidate } });
        }
      };

      pc.ontrack = (e) => {
        upsertPeer(id, { stream: e.streams[0] ?? null });
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === "connected") {
          applyQuality();
        } else if (pc.connectionState === "failed") {
          void pc.restartIce?.();
        }
      };

      return pc;
    };

    const callPeer = async (id: string) => {
      const pc = makePC(id);
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      socket.emit("signal", { to: id, data: { description: pc.localDescription } });
    };

    const handleSignal = async ({
      from,
      data,
    }: {
      from: string;
      data: { description?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit };
    }) => {
      let pc = pcs.get(from);
      if (data.description) {
        if (!pc) pc = makePC(from);
        const isPolite = (socket.id ?? "") < from;
        const offerCollision =
          data.description.type === "offer" && pc.signalingState !== "stable";

        if (offerCollision && !isPolite) {
          return;
        }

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

    const makeWatchPC = (id: string): RTCPeerConnection => {
      watchPcs.get(id)?.close();
      const pc = new RTCPeerConnection(rtcConfig);
      watchPcs.set(id, pc);
      watchStreamRef.current?.getTracks().forEach((t) => pc.addTrack(t, watchStreamRef.current!));

      pc.onicecandidate = (e) => {
        if (e.candidate) {
          socket.emit("signal", {
            to: id,
            channel: "watch",
            data: { candidate: e.candidate },
          });
        }
      };

      pc.ontrack = (e) => {
        const incoming = e.streams[0];
        if (incoming) {
          setRemoteWatchStream(incoming);
        } else {
          setRemoteWatchStream((prev) => {
            const next = prev ? new MediaStream(prev.getTracks()) : new MediaStream();
            next.addTrack(e.track);
            return next;
          });
        }
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === "connected") {
          applyWatchStreamQuality(pc);
        } else if (pc.connectionState === "failed") {
          void pc.restartIce?.();
        }
      };

      return pc;
    };

    const callWatchPeer = async (id: string) => {
      const pc = makeWatchPC(id);
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      socket.emit("signal", {
        to: id,
        channel: "watch",
        data: { description: pc.localDescription },
      });
    };

    const handleWatchSignal = async ({
      from,
      data,
    }: {
      from: string;
      data: { description?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit };
    }) => {
      let pc = watchPcs.get(from);
      if (data.description) {
        if (!pc) pc = makeWatchPC(from);
        await pc.setRemoteDescription(data.description);
        if (data.description.type === "offer") {
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          socket.emit("signal", {
            to: from,
            channel: "watch",
            data: { description: pc.localDescription },
          });
        }
      } else if (data.candidate && pc) {
        await pc.addIceCandidate(data.candidate).catch(() => {});
      }
    };

    const onSignal = (msg: {
      from: string;
      channel?: "call" | "watch";
      data: { description?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit };
    }) => {
      if (msg.channel === "watch") {
        const prev = watchQueues.get(msg.from) ?? Promise.resolve();
        watchQueues.set(
          msg.from,
          prev.then(() => handleWatchSignal(msg)).catch(() => {})
        );
        return;
      }
      const prev = queues.get(msg.from) ?? Promise.resolve();
      queues.set(
        msg.from,
        prev.then(() => handleSignal(msg)).catch(() => {})
      );
    };

    const onPeerJoined = ({
      id,
      name: peerName,
      micOn: peerMic,
      camOn: peerCam,
      screenSharing: peerScreen,
    }: {
      id: string;
      name: string;
      micOn?: boolean;
      camOn?: boolean;
      screenSharing?: boolean;
    }) => {
      upsertPeer(id, {
        name: peerName,
        micOn: peerMic ?? true,
        camOn: peerCam ?? true,
        screenSharing: peerScreen ?? false,
      });
      if (watchStreamRef.current) {
        void callWatchPeer(id).catch(() => {});
      }
    };

    const onPeerMedia = ({
      id,
      micOn: peerMic,
      camOn: peerCam,
      screenSharing: peerScreen,
    }: {
      id: string;
      micOn: boolean;
      camOn: boolean;
      screenSharing?: boolean;
    }) => {
      upsertPeer(id, {
        micOn: peerMic,
        camOn: peerCam,
        screenSharing: peerScreen ?? false,
      });
    };

    const onPeerLeft = ({ id }: { id: string }) => dropPeer(id);
    const onHostChanged = ({ hostId: nextHostId }: { hostId: string | null }) =>
      setHostId(nextHostId);
    const onRoomLocked = ({ locked: nextLocked }: { locked: boolean }) => setLocked(nextLocked);
    const onRoomKicked = ({ reason }: { reason: string }) => {
      setError(reason || "You were removed from the room.");
      setStatus("error");
    };
    const onWatch = (s: WatchState | null) => {
      setWatch(s ? { ...s } : null);
      if (!s) {
        watchPcs.forEach((pc) => pc.close());
        watchPcs.clear();
        watchStreamRef.current = null;
        setRemoteWatchStream(null);
      }
    };
    const onQueue = ({ queue: nextQueue }: { queue?: QueueItem[] }) => setQueue(nextQueue ?? []);
    const onChat = (msg: ChatMessage) => setMessages((prev) => [...prev.slice(-99), msg]);
    const onReaction = (ev: ReactionEvent) => {
      setReactions((prev) => [...prev.slice(-14), ev]);
      setTimeout(() => {
        setReactions((prev) => prev.filter((item) => item.id !== ev.id));
      }, 2400);
    };
    const onPerm = ({ controllers: next }: { controllers?: string[] }) =>
      setControllers(next ?? []);
    const onDisconnect = () => {
      if (!cancelled) setStatus("reconnecting");
    };

    const join = () => {
      pcs.forEach((pc) => pc.close());
      pcs.clear();
      queues.clear();
      setPeers({});

      const initialMic = Boolean(local?.getAudioTracks().some((t) => t.enabled));
      const initialCam = Boolean(local?.getVideoTracks().some((t) => t.enabled));

      socket.emit(
        "room:join",
        { code, name, micOn: initialMic, camOn: initialCam },
        (res: RoomJoinResponse) => {
          if (cancelled) return;
          if (!res.ok) {
            setError(res.error);
            setStatus("error");
            return;
          }
          joinedOnceRef.current = true;
          setSelfId(res.selfId);
          setHostId(res.hostId);
          setLocked(res.locked);
          setWatch(res.watch ? { ...res.watch } : null);
          setQueue(res.queue ?? []);
          setControllers(res.controllers ?? []);
          res.peers.forEach((p) =>
            upsertPeer(p.id, {
              name: p.name,
              micOn: p.micOn,
              camOn: p.camOn,
              screenSharing: p.screenSharing,
            })
          );
          setStatus("joined");
          res.peers.forEach((p) => {
            void callPeer(p.id).catch(() => {});
          });
        }
      );
    };

    const statsInterval = setInterval(() => {
      if (pcs.size === 0) return;
      void collectPeerStats(pcs).then((next) => {
        if (!cancelled) setPeerStats(next);
      });
    }, 5000);

    void (async () => {
      try {
        rtcConfig = await fetchRtcConfig();
        rtcConfigRef.current = rtcConfig;
        local = await acquireLocalMedia(prefsRef.current);
        if (cancelled) {
          local?.getTracks().forEach((t) => t.stop());
          return;
        }
        local?.getAudioTracks().forEach((t) => {
          t.contentHint = "speech";
        });
        localRef.current = local;
        setLocalStream(local);
        setCamOn(Boolean(local?.getVideoTracks().some((t) => t.enabled)));
        setMicOn(Boolean(local?.getAudioTracks().some((t) => t.enabled)));

        socket.on("signal", onSignal);
        socket.on("peer:joined", onPeerJoined);
        socket.on("peer:media", onPeerMedia);
        socket.on("peer:left", onPeerLeft);
        socket.on("host:changed", onHostChanged);
        socket.on("room:locked", onRoomLocked);
        socket.on("room:kicked", onRoomKicked);
        socket.on("watch:update", onWatch);
        socket.on("queue:update", onQueue);
        socket.on("chat:message", onChat);
        socket.on("reaction:event", onReaction);
        socket.on("perm:update", onPerm);
        socket.on("disconnect", onDisconnect);
        socket.on("connect", join);
        socket.on("connect_error", () => {
          if (cancelled) return;
          if (joinedOnceRef.current) {
            setStatus("reconnecting");
          } else {
            setError("Can't reach the server. Please check that the backend is running.");
            setStatus("error");
          }
        });
        socket.connect();
      } catch (err) {
        if (cancelled) return;
        const domName = err instanceof DOMException ? err.name : "";
        const message = err instanceof Error ? err.message : "Could not access camera or microphone.";
        setError(
          domName === "NotAllowedError"
            ? "Camera/microphone permission was blocked. Allow access in your browser and try again."
            : message
        );
        setStatus("error");
      }
    })();

    return () => {
      cancelled = true;
      joinedOnceRef.current = false;
      applyQualityRef.current = null;
      clearInterval(statsInterval);
      if (releaseTimer.current) clearTimeout(releaseTimer.current);
      socket.off("signal", onSignal);
      socket.off("peer:joined", onPeerJoined);
      socket.off("peer:media", onPeerMedia);
      socket.off("peer:left", onPeerLeft);
      socket.off("host:changed", onHostChanged);
      socket.off("room:locked", onRoomLocked);
      socket.off("room:kicked", onRoomKicked);
      socket.off("watch:update", onWatch);
      socket.off("queue:update", onQueue);
      socket.off("chat:message", onChat);
      socket.off("reaction:event", onReaction);
      socket.off("perm:update", onPerm);
      socket.off("disconnect", onDisconnect);
      socket.off("connect", join);
      socket.off("connect_error");
      socket.disconnect();
      pcs.forEach((pc) => pc.close());
      pcs.clear();
      watchPcs.forEach((pc) => pc.close());
      watchPcs.clear();
      watchStreamRef.current = null;
      if (localFileUrlRef.current) {
        URL.revokeObjectURL(localFileUrlRef.current);
        localFileUrlRef.current = null;
      }
      if (localSubUrlRef.current) {
        URL.revokeObjectURL(localSubUrlRef.current);
        localSubUrlRef.current = null;
      }
      screenRef.current?.getTracks().forEach((t) => t.stop());
      local?.getTracks().forEach((t) => t.stop());
      localRef.current = null;
    };
  }, [code, name]);

  const watching = !!watch;
  useEffect(() => {
    watchingRef.current = watching;
    applyQualityRef.current?.();

    const track = localStream?.getAudioTracks()[0];
    if (!track) return;
    if (releaseTimer.current) clearTimeout(releaseTimer.current);

    if (watching) {
      micBeforeRef.current = track.enabled;
      track.enabled = false;
      socket.emit("media:state", { micOn: false });
    } else {
      track.enabled = micBeforeRef.current;
      socket.emit("media:state", { micOn: track.enabled });
    }
  }, [watching, localStream]);

  const pttStart = useCallback(() => {
    if (!watchingRef.current) return;
    const track = localRef.current?.getAudioTracks()[0];
    if (!track) return;
    if (releaseTimer.current) clearTimeout(releaseTimer.current);
    track.enabled = true;
    setTalking(true);
    socket.emit("media:state", { micOn: true });
  }, []);

  const pttEnd = useCallback(() => {
    if (releaseTimer.current) clearTimeout(releaseTimer.current);
    releaseTimer.current = setTimeout(() => {
      if (!watchingRef.current) return;
      const track = localRef.current?.getAudioTracks()[0];
      if (!track) return;
      track.enabled = false;
      setTalking(false);
      socket.emit("media:state", { micOn: false });
    }, 300);
  }, []);

  const toggleMic = useCallback(() => {
    if (watchingRef.current) return;
    const track = localRef.current?.getAudioTracks()[0];
    if (!track) return;
    track.enabled = !track.enabled;
    setMicOn(track.enabled);
    socket.emit("media:state", { micOn: track.enabled });
  }, []);

  const toggleCam = useCallback(() => {
    const track = localRef.current?.getVideoTracks()[0];
    if (!track) return;
    track.enabled = !track.enabled;
    setCamOn(track.enabled);
    socket.emit("media:state", { camOn: track.enabled });
  }, []);

  const stopScreenShare = useCallback(() => {
    const camTrack = localRef.current?.getVideoTracks()[0] ?? null;
    pcsRef.current.forEach((pc) => {
      pc.getSenders().forEach((sender) => {
        if (sender.track?.kind === "video") {
          void sender.replaceTrack(camTrack);
        }
      });
    });
    screenRef.current?.getTracks().forEach((t) => t.stop());
    screenRef.current = null;
    setScreenStream(null);
    setScreenSharing(false);
    socket.emit("media:state", { screenSharing: false, camOn: Boolean(camTrack?.enabled) });
  }, []);

  const toggleScreenShare = useCallback(async () => {
    if (screenSharing) {
      stopScreenShare();
      return;
    }
    if (!navigator.mediaDevices?.getDisplayMedia) return;

    try {
      const displayStream = await navigator.mediaDevices.getDisplayMedia({ video: true });
      const screenTrack = displayStream.getVideoTracks()[0];
      if (!screenTrack) return;

      screenRef.current = displayStream;
      setScreenStream(displayStream);
      pcsRef.current.forEach((pc) => {
        pc.getSenders().forEach((sender) => {
          if (sender.track?.kind === "video") {
            void sender.replaceTrack(screenTrack);
          }
        });
      });

      screenTrack.onended = () => {
        stopScreenShare();
      };

      setScreenSharing(true);
      socket.emit("media:state", { screenSharing: true, camOn: true });
    } catch {
      // User cancelled screen share prompt
    }
  }, [screenSharing, stopScreenShare]);

  const watchSet = useCallback((url: string, subtitleUrl?: string) => {
    if (localFileUrlRef.current) {
      URL.revokeObjectURL(localFileUrlRef.current);
      localFileUrlRef.current = null;
      setLocalFileUrl(null);
    }
    if (localSubUrlRef.current) {
      URL.revokeObjectURL(localSubUrlRef.current);
      localSubUrlRef.current = null;
      setLocalSubUrl(null);
    }
    socket.emit("watch:set", subtitleUrl ? { url, subtitleUrl } : { url });
  }, []);

  const startLocalWatch = useCallback(async (file: File, subtitleFile?: File) => {
    if (localFileUrlRef.current) {
      URL.revokeObjectURL(localFileUrlRef.current);
    }
    if (localSubUrlRef.current) {
      URL.revokeObjectURL(localSubUrlRef.current);
      localSubUrlRef.current = null;
      setLocalSubUrl(null);
    }
    const objUrl = URL.createObjectURL(file);
    localFileUrlRef.current = objUrl;
    setLocalFileUrl(objUrl);

    if (subtitleFile) {
      const subUrl = await createSubtitleObjectUrl(subtitleFile);
      localSubUrlRef.current = subUrl;
      setLocalSubUrl(subUrl);
    }

    socket.emit("watch:set", { url: `local://${file.name}` });
  }, []);

  const publishWatchStream = useCallback((stream: MediaStream | null) => {
    watchPcsRef.current.forEach((pc) => pc.close());
    watchPcsRef.current.clear();
    watchStreamRef.current = stream;

    if (!stream || stream.getTracks().length === 0) return;

    Object.keys(peersRef.current).forEach((peerId) => {
      const pc = new RTCPeerConnection(rtcConfigRef.current);
      watchPcsRef.current.set(peerId, pc);
      stream.getTracks().forEach((t) => pc.addTrack(t, stream));
      pc.onicecandidate = (e) => {
        if (e.candidate) {
          socket.emit("signal", {
            to: peerId,
            channel: "watch",
            data: { candidate: e.candidate },
          });
        }
      };
      pc.onconnectionstatechange = () => {
        if (pc.connectionState === "connected") {
          applyWatchStreamQuality(pc);
        } else if (pc.connectionState === "failed") {
          void pc.restartIce?.();
        }
      };
      void (async () => {
        try {
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          socket.emit("signal", {
            to: peerId,
            channel: "watch",
            data: { description: pc.localDescription },
          });
        } catch {
          // Ignore offer failure for disconnected peer
        }
      })();
    });
  }, []);

  const watchControl = useCallback((playing: boolean, time: number, rate?: number) => {
    socket.emit("watch:control", rate !== undefined ? { playing, time, rate } : { playing, time });
  }, []);

  const watchClose = useCallback(() => socket.emit("watch:close"), []);

  const watchSync = useCallback(
    () =>
      new Promise<WatchState | null>((resolve) =>
        socket.timeout(3000).emit("watch:sync", (err: unknown, s: WatchState | null) =>
          resolve(err ? null : s)
        )
      ),
    []
  );

  const watchHistory = useCallback(
    () =>
      new Promise<WatchHistoryItem[]>((resolve) =>
        socket.timeout(3000).emit("watch:history", (err: unknown, rows: WatchHistoryItem[]) =>
          resolve(err ? [] : rows ?? [])
        )
      ),
    []
  );

  const queueAdd = useCallback((url: string, subtitleUrl?: string) => {
    socket.emit("queue:add", subtitleUrl ? { url, subtitleUrl } : { url });
  }, []);

  const queueRemove = useCallback((id: string) => socket.emit("queue:remove", { id }), []);
  const queueVote = useCallback((id: string) => socket.emit("queue:vote", { id }), []);
  const queueNext = useCallback(() => socket.emit("queue:next"), []);
  const sendChat = useCallback((text: string) => socket.emit("chat:send", { text }), []);
  const sendReaction = useCallback((emoji: string) => socket.emit("reaction:send", { emoji }), []);
  const toggleLock = useCallback(() => socket.emit("room:lock", { locked: !locked }), [locked]);
  const kickPeer = useCallback((id: string) => socket.emit("room:kick", { id }), []);
  const transferHost = useCallback((id: string) => socket.emit("host:transfer", { id }), []);
  const setPermission = useCallback(
    (id: string, allowed: boolean) => socket.emit("perm:set", { id, allowed }),
    []
  );

  return {
    status,
    error,
    localStream,
    screenStream,
    peers,
    peerStats,
    hostId,
    selfId,
    locked,
    micOn: watching ? talking : micOn,
    camOn,
    screenSharing,
    toggleMic,
    toggleCam,
    toggleScreenShare,
    watch,
    localFileUrl,
    localSubUrl,
    remoteWatchStream,
    queue,
    messages,
    reactions,
    watchSet,
    startLocalWatch,
    publishWatchStream,
    watchControl,
    watchClose,
    watchSync,
    watchHistory,
    queueAdd,
    queueRemove,
    queueVote,
    queueNext,
    sendChat,
    sendReaction,
    toggleLock,
    kickPeer,
    transferHost,
    controllers,
    setPermission,
    talking: watching && talking,
    pttStart,
    pttEnd,
  };
}
