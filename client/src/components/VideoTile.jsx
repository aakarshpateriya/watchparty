import { useEffect, useRef } from "react";
import { Crown, MicOff, PlayCircle } from "lucide-react";

export default function VideoTile({
  stream, name, isSelf, isHost, showAvatar, micOff, talking,
  isController, canManage, onTogglePerm,
}) {
  const ref = useRef(null);

  useEffect(() => {
    if (ref.current && ref.current.srcObject !== stream) {
      ref.current.srcObject = stream || null;
    }
  }, [stream]);

  return (
    <div className={`tile ${isSelf ? "self" : ""} ${talking ? "talking" : ""}`}>
      <video ref={ref} autoPlay playsInline muted={isSelf} />
      {showAvatar && (
        <div className="avatar">
          <span>{(name || "?").charAt(0).toUpperCase()}</span>
        </div>
      )}

      {canManage && (
        <button
          className={`perm-btn ${isController ? "on" : ""}`}
          onClick={onTogglePerm}
          title={isController ? "Take away control" : "Let this person play / pause / seek"}
        >
          <PlayCircle size={14} /> {isController ? "Can control" : "Give control"}
        </button>
      )}
      {!canManage && isController && (
        <div className="perm-badge"><PlayCircle size={13} /> Controller</div>
      )}

      <div className="tile-label">
        {isHost && <Crown size={14} color="#ffc857" />}
        {name}
        {isSelf && " (You)"}
        {micOff && <MicOff size={14} color="#ff8fa3" />}
      </div>
    </div>
  );
}