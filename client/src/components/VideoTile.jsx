import { useEffect, useRef } from "react";
import { Crown, MicOff } from "lucide-react";

export default function VideoTile({ stream, name, isSelf, isHost, showAvatar, micOff }) {
  const ref = useRef(null);

  useEffect(() => {
    if (ref.current && ref.current.srcObject !== stream) {
      ref.current.srcObject = stream || null;
    }
  }, [stream]);

  return (
    <div className={`tile ${isSelf ? "self" : ""}`}>
      <video ref={ref} autoPlay playsInline muted={isSelf} />
      {showAvatar && (
        <div className="avatar">
          <span>{(name || "?").charAt(0).toUpperCase()}</span>
        </div>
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