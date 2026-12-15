import { useState } from "react";
import { Mic, MicOff, Video, VideoOff, PhoneOff, Link2, Users, KeyRound, Film } from "lucide-react";
import { useRoom } from "../hooks/useRoom";
import VideoTile from "./VideoTile";
import Player from "./Player";
import WatchModal from "./WatchModal";

export default function Room({ code, name, onLeave }) {
  const {
    status, error, localStream, peers, hostId, selfId, micOn, camOn, toggleMic, toggleCam,
    watch, watchSet, watchControl, watchClose, watchSync, watchHistory,
  } = useRoom(code, name);

  const [toast, setToast] = useState("");
  const [modal, setModal] = useState(false);

  const copy = async (text, label) => {
    try { await navigator.clipboard.writeText(text); } catch { /* ignore */ }
    setToast(`${label} copied!`);
    setTimeout(() => setToast(""), 1600);
  };

  if (status === "error") {
    return (
      <div className="center-screen">
        <div className="landing-card" style={{ textAlign: "center" }}>
          <h2 style={{ marginBottom: 10 }}>Couldn't join the room</h2>
          <p className="tagline" style={{ margin: "0 0 20px" }}>{error}</p>
          <button className="btn-primary" onClick={onLeave}>Back to home</button>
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
  const remote = Object.values(peers);
  const total = remote.length + 1;
  const inviteLink = `${window.location.origin}/?room=${code}`;

  const tiles = (
    <>
      <VideoTile stream={localStream} name={name} isSelf isHost={isHost} showAvatar={!camOn} micOff={!micOn} />
      {remote.map((p) => (
        <VideoTile key={p.id} stream={p.stream} name={p.name} isHost={p.id === hostId} showAvatar={!p.stream} />
      ))}
    </>
  );

  return (
    <div className="room">
      <header className="topbar">
        <div className="chips">
          <div className="chip key" title="Click to copy room key" onClick={() => copy(code, "Room key")}>
            <KeyRound size={15} /> {code}
          </div>
          <div className="chip hide-sm"><Users size={15} /> {total} / 5</div>
          {status === "reconnecting" && <div className="chip">Reconnecting…</div>}
        </div>
        <div className="chip hide-sm">
          {isHost ? "👑 You are the host" : watch ? "🎬 Watching with the group" : "Guest"}
        </div>
      </header>

      <main className="stage">
        {watch ? (
          <div className="theatre">
            <Player
              key={watch.url}
              watch={watch}
              isHost={isHost}
              onControl={watchControl}
              onSync={watchSync}
              onClose={watchClose}
            />
            <div className="strip">{tiles}</div>
          </div>
        ) : (
          <div className="grid" data-n={total}>{tiles}</div>
        )}
      </main>

      <footer className="controls">
        <button className={`ctl ${micOn ? "" : "off"}`} onClick={toggleMic} title="Mute / unmute">
          {micOn ? <Mic size={22} /> : <MicOff size={22} />}
        </button>
        <button className={`ctl ${camOn ? "" : "off"}`} onClick={toggleCam} title="Camera on / off">
          {camOn ? <Video size={22} /> : <VideoOff size={22} />}
        </button>
        {isHost && (
          <button className="ctl accent" onClick={() => setModal(true)} title="Watch something together">
            <Film size={22} />
          </button>
        )}
        <button className="ctl" onClick={() => copy(inviteLink, "Invite link")} title="Copy invite link">
          <Link2 size={22} />
        </button>
        <button className="ctl leave" onClick={onLeave} title="Leave room">
          <PhoneOff size={22} />
        </button>
      </footer>

      {modal && (
        <WatchModal
          onClose={() => setModal(false)}
          onLoadHistory={watchHistory}
          onStart={(url) => { watchSet(url); setModal(false); }}
        />
      )}
      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}