import { useEffect, useRef } from "react";
import { Crown, MicOff, MonitorUp, PlayCircle, UserX } from "lucide-react";
import { useVoiceActivity } from "../hooks/useVoiceActivity";
import type { PeerStats } from "../types/room";

interface VideoTileProps {
  stream: MediaStream | null;
  name: string;
  isSelf?: boolean;
  isHost?: boolean;
  showAvatar?: boolean;
  micOff?: boolean;
  talking?: boolean;
  screenSharing?: boolean;
  isController?: boolean;
  canManage?: boolean;
  stats?: PeerStats;
  onTogglePerm?: () => void;
  onTransferHost?: () => void;
  onKick?: () => void;
}

export default function VideoTile({
  stream,
  name,
  isSelf = false,
  isHost = false,
  showAvatar = false,
  micOff = false,
  talking = false,
  screenSharing = false,
  isController = false,
  canManage = false,
  stats,
  onTogglePerm,
  onTransferHost,
  onKick,
}: VideoTileProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const voiceActive = useVoiceActivity(stream, !micOff);
  const isSpeaking = talking || voiceActive;

  useEffect(() => {
    if (videoRef.current && videoRef.current.srcObject !== stream) {
      videoRef.current.srcObject = stream || null;
    }
  }, [stream]);

  return (
    <div
      className={`tile ${isSelf && !screenSharing ? "self" : ""} ${isSpeaking ? "talking" : ""}`}
    >
      <video ref={videoRef} autoPlay playsInline muted={isSelf} />
      {showAvatar && !screenSharing && (
        <div className="avatar">
          <span>{(name || "?").charAt(0).toUpperCase()}</span>
        </div>
      )}

      {canManage && (
        <div className="tile-actions">
          <button
            className={`perm-btn ${isController ? "on" : ""}`}
            onClick={onTogglePerm}
            title={isController ? "Take away control" : "Let this person play / pause / seek"}
          >
            <PlayCircle size={14} /> {isController ? "Can control" : "Give control"}
          </button>
          {onTransferHost && (
            <button
              className="perm-btn"
              onClick={onTransferHost}
              title="Transfer host to this person"
            >
              <Crown size={13} /> Host
            </button>
          )}
          {onKick && (
            <button className="perm-btn danger" onClick={onKick} title="Remove from room">
              <UserX size={13} />
            </button>
          )}
        </div>
      )}
      {!canManage && isController && (
        <div className="perm-badge">
          <PlayCircle size={13} /> Controller
        </div>
      )}

      {stats && stats.connectionType !== "unknown" && (
        <div className="net-badge" title="WebRTC connection mode">
          {stats.connectionType === "relay" ? "Relay" : "P2P"}
          {stats.rttMs !== null ? ` · ${stats.rttMs}ms` : ""}
        </div>
      )}

      <div className="tile-label">
        {isHost && <Crown size={14} color="#ffc857" />}
        {screenSharing && <MonitorUp size={14} color="#63e6be" />}
        {name}
        {isSelf && " (You)"}
        {micOff && <MicOff size={14} color="#ff8fa3" />}
      </div>
    </div>
  );
}
