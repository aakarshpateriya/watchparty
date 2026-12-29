import { useEffect, useState } from "react";
import {
  Mic,
  MicOff,
  Video,
  VideoOff,
  PhoneOff,
  Link2,
  Users,
  KeyRound,
  Film,
  MonitorUp,
  MessageSquare,
  Lock,
  Unlock,
} from "lucide-react";
import { useRoom } from "../hooks/useRoom";
import type { MediaPreferences } from "../types/room";
import ChatPanel from "./ChatPanel";
import Player from "./player/Player";
import ReactionsOverlay from "./ReactionsOverlay";
import VideoTile from "./VideoTile";
import WatchModal from "./WatchModal";

interface RoomProps {
  code: string;
  name: string;
  prefs: MediaPreferences;
  onLeave: () => void;
}

export default function Room({ code, name, prefs, onLeave }: RoomProps) {
  const {
    status,
    error,
    localStream,
    screenStream,
    peers,
    peerStats,
    hostId,
    selfId,
    locked,
    micOn,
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
    talking,
    pttStart,
    pttEnd,
  } = useRoom(code, name, prefs);

  const [toast, setToast] = useState("");
  const [modal, setModal] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const watching = !!watch;

  useEffect(() => {
    if (!watching) return;
    const isTyping = (target: EventTarget | null): boolean => {
      if (!(target instanceof HTMLElement)) return false;
      if (target.tagName === "TEXTAREA" || target.isContentEditable) return true;
      if (target.tagName === "INPUT") {
        const type = (target as HTMLInputElement).type;
        return type !== "range" && type !== "button";
      }
      return false;
    };

    const down = (e: KeyboardEvent) => {
      if (e.code !== "Space" || isTyping(e.target)) return;
      e.preventDefault();
      if (!e.repeat) pttStart();
    };
    const up = (e: KeyboardEvent) => {
      if (e.code !== "Space" || isTyping(e.target)) return;
      e.preventDefault();
      pttEnd();
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", pttEnd);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", pttEnd);
    };
  }, [watching, pttStart, pttEnd]);

  const copy = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Clipboard may be unavailable in insecure contexts
    }
    setToast(`${label} copied!`);
    setTimeout(() => setToast(""), 1600);
  };

  if (status === "error") {
    return (
      <div className="center-screen">
        <div className="landing-card" style={{ textAlign: "center" }}>
          <h2 style={{ marginBottom: 10 }}>Couldn't join the room</h2>
          <p className="tagline" style={{ margin: "0 0 20px" }}>
            {error}
          </p>
          <button className="btn-primary" onClick={onLeave}>
            Back to home
          </button>
        </div>
      </div>
    );
  }

  if (status === "joining") {
    return (
      <div className="center-screen">
        <div className="spinner" />
        <p style={{ color: "var(--muted)" }}>Starting camera and joining room…</p>
      </div>
    );
  }

  const isHost = selfId === hostId;
  const canControl = isHost || (selfId !== null && controllers.includes(selfId));
  const remote = Object.values(peers);
  const total = remote.length + 1;
  const inviteLink = `${window.location.origin}/?room=${code}`;

  const tiles = (
    <>
      <VideoTile
        stream={screenSharing && screenStream ? screenStream : localStream}
        name={name}
        isSelf
        isHost={isHost}
        showAvatar={!camOn}
        micOff={!micOn}
        talking={talking}
        screenSharing={screenSharing}
        isController={!isHost && selfId !== null && controllers.includes(selfId)}
      />
      {remote.map((p) => (
        <VideoTile
          key={p.id}
          stream={p.stream}
          name={p.name}
          isHost={p.id === hostId}
          showAvatar={!p.stream || !p.camOn}
          micOff={!p.micOn}
          screenSharing={p.screenSharing}
          isController={controllers.includes(p.id)}
          canManage={isHost}
          stats={peerStats[p.id]}
          onTogglePerm={() => setPermission(p.id, !controllers.includes(p.id))}
          onTransferHost={() => transferHost(p.id)}
          onKick={() => kickPeer(p.id)}
        />
      ))}
    </>
  );

  return (
    <div className="room">
      <header className="topbar">
        <div className="chips">
          <div
            className="chip key"
            title="Click to copy room key"
            onClick={() => void copy(code, "Room key")}
          >
            <KeyRound size={15} /> {code}
          </div>
          <div className="chip hide-sm">
            <Users size={15} /> {total} / 5
          </div>
          {locked && (
            <div className="chip">
              <Lock size={14} /> Locked
            </div>
          )}
          {status === "reconnecting" && <div className="chip">Reconnecting…</div>}
        </div>
        <div className="chip hide-sm">
          {watching
            ? "🎙️ Movie mode: hold the mic button or Space to talk"
            : isHost
              ? "👑 You are the host"
              : "Guest"}
        </div>
      </header>

      <main className={`stage-shell ${chatOpen ? "with-chat" : ""}`}>
        <div className="stage">
          {watch ? (
            <div className="theatre">
              <Player
                key={watch.url}
                watch={watch}
                isHost={isHost}
                canControl={canControl}
                hasNext={queue.length > 0}
                duckAudio={talking || remote.some((p) => p.micOn)}
                localFileUrl={localFileUrl}
                localSubUrl={localSubUrl}
                remoteWatchStream={remoteWatchStream}
                reactions={reactions}
                onControl={watchControl}
                onSync={watchSync}
                onPublishWatchStream={publishWatchStream}
                onNext={queueNext}
                onClose={watchClose}
              />
              <div className="strip">{tiles}</div>
            </div>
          ) : (
            <div className="grid-wrap">
              <div className="grid" data-n={total}>
                {tiles}
              </div>
              <ReactionsOverlay reactions={reactions} />
            </div>
          )}
        </div>

        {chatOpen && (
          <ChatPanel
            messages={messages}
            selfId={selfId}
            onSend={sendChat}
            onReact={sendReaction}
            onClose={() => setChatOpen(false)}
          />
        )}
      </main>

      <footer className="controls">
        {watching ? (
          <button
            className={`ctl ptt ${talking ? "talking" : ""}`}
            title="Hold to talk (or hold Space)"
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              pttStart();
            }}
            onPointerUp={pttEnd}
            onPointerCancel={pttEnd}
            onLostPointerCapture={pttEnd}
            onContextMenu={(e) => e.preventDefault()}
          >
            {talking ? <Mic size={22} /> : <MicOff size={22} />}
            <span>{talking ? "Talking…" : "Hold to talk"}</span>
          </button>
        ) : (
          <button className={`ctl ${micOn ? "" : "off"}`} onClick={toggleMic} title="Mute / unmute">
            {micOn ? <Mic size={22} /> : <MicOff size={22} />}
          </button>
        )}
        <button
          className={`ctl ${camOn ? "" : "off"}`}
          onClick={toggleCam}
          title="Camera on / off"
        >
          {camOn ? <Video size={22} /> : <VideoOff size={22} />}
        </button>
        <button
          className={`ctl ${screenSharing ? "accent" : ""}`}
          onClick={() => void toggleScreenShare()}
          title={screenSharing ? "Stop sharing screen" : "Share screen"}
        >
          <MonitorUp size={22} />
        </button>
        {canControl && (
          <button
            className="ctl accent"
            onClick={() => setModal(true)}
            title="Watch something together / Queue"
          >
            <Film size={22} />
          </button>
        )}
        {isHost && (
          <button
            className={`ctl ${locked ? "off" : ""}`}
            onClick={toggleLock}
            title={locked ? "Unlock room" : "Lock room"}
          >
            {locked ? <Lock size={20} /> : <Unlock size={20} />}
          </button>
        )}
        <button
          className={`ctl ${chatOpen ? "accent" : ""}`}
          onClick={() => setChatOpen((o) => !o)}
          title="Toggle chat & reactions"
        >
          <MessageSquare size={22} />
        </button>
        <button
          className="ctl"
          onClick={() => void copy(inviteLink, "Invite link")}
          title="Copy invite link"
        >
          <Link2 size={22} />
        </button>
        <button className="ctl leave" onClick={onLeave} title="Leave room">
          <PhoneOff size={22} />
        </button>
      </footer>

      {modal && (
        <WatchModal
          isHost={isHost}
          selfId={selfId}
          queue={queue}
          onClose={() => setModal(false)}
          onLoadHistory={watchHistory}
          onStart={(url, sub) => {
            watchSet(url, sub);
            setModal(false);
          }}
          onStartLocal={(file, subFile) => {
            void startLocalWatch(file, subFile);
            setModal(false);
          }}
          onAddQueue={queueAdd}
          onRemoveQueue={queueRemove}
          onVoteQueue={queueVote}
        />
      )}
      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
