import { useEffect, useRef, useState } from "react";
import { Mic, MicOff, Video, VideoOff, X } from "lucide-react";
import type { MediaPreferences } from "../types/room";

interface LobbyModalProps {
  code: string;
  name: string;
  onCancel: () => void;
  onJoin: (prefs: MediaPreferences) => void;
}

export default function LobbyModal({ code, name, onCancel, onJoin }: LobbyModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [audioDeviceId, setAudioDeviceId] = useState("");
  const [videoDeviceId, setVideoDeviceId] = useState("");
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(true);
  const [previewError, setPreviewError] = useState("");

  useEffect(() => {
    let active = true;
    let stream: MediaStream | null = null;

    const startPreview = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setPreviewError("Camera preview requires HTTPS or localhost.");
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: videoDeviceId ? { deviceId: { exact: videoDeviceId } } : true,
          audio: audioDeviceId ? { deviceId: { exact: audioDeviceId } } : true,
        });
        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        stream.getVideoTracks().forEach((t) => {
          t.enabled = camOn;
        });
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
        const list = await navigator.mediaDevices.enumerateDevices();
        if (active) setDevices(list);
      } catch {
        if (active) setPreviewError("Could not access camera/mic; you can still join receive-only.");
      }
    };

    void startPreview();

    return () => {
      active = false;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [audioDeviceId, videoDeviceId, camOn]);

  const mics = devices.filter((d) => d.kind === "audioinput");
  const cams = devices.filter((d) => d.kind === "videoinput");

  return (
    <div className="modal-backdrop" onMouseDown={onCancel}>
      <div className="modal lobby-modal" onMouseDown={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <div className="brand">Ready to join {code}?</div>
          <button type="button" className="pbtn" aria-label="Close" onClick={onCancel}>
            <X size={18} />
          </button>
        </div>

        <div className="lobby-preview">
          <video ref={videoRef} autoPlay playsInline muted />
          {(!camOn || previewError) && (
            <div className="avatar">
              <span>{(name || "?").charAt(0).toUpperCase()}</span>
            </div>
          )}
        </div>
        {previewError && <div className="hint">{previewError}</div>}

        <div className="lobby-toggles">
          <button
            type="button"
            className={`btn-ghost ${!micOn ? "off" : ""}`}
            onClick={() => setMicOn((v) => !v)}
          >
            {micOn ? <Mic size={16} /> : <MicOff size={16} />} {micOn ? "Mic On" : "Mic Off"}
          </button>
          <button
            type="button"
            className={`btn-ghost ${!camOn ? "off" : ""}`}
            onClick={() => setCamOn((v) => !v)}
          >
            {camOn ? <Video size={16} /> : <VideoOff size={16} />} {camOn ? "Cam On" : "Cam Off"}
          </button>
        </div>

        {mics.length > 0 && (
          <div className="field">
            <label htmlFor="lobby-mic">Microphone</label>
            <select
              id="lobby-mic"
              className="input"
              value={audioDeviceId}
              onChange={(e) => setAudioDeviceId(e.target.value)}
            >
              <option value="">Default microphone</option>
              {mics.map((d, i) => (
                <option key={d.deviceId || i} value={d.deviceId}>
                  {d.label || `Microphone ${i + 1}`}
                </option>
              ))}
            </select>
          </div>
        )}

        {cams.length > 0 && (
          <div className="field">
            <label htmlFor="lobby-cam">Camera</label>
            <select
              id="lobby-cam"
              className="input"
              value={videoDeviceId}
              onChange={(e) => setVideoDeviceId(e.target.value)}
            >
              <option value="">Default camera</option>
              {cams.map((d, i) => (
                <option key={d.deviceId || i} value={d.deviceId}>
                  {d.label || `Camera ${i + 1}`}
                </option>
              ))}
            </select>
          </div>
        )}

        <button
          type="button"
          className="btn-primary"
          onClick={() =>
            onJoin({
              audioDeviceId: audioDeviceId || undefined,
              videoDeviceId: videoDeviceId || undefined,
              micOn,
              camOn,
            })
          }
        >
          Join as {name}
        </button>
      </div>
    </div>
  );
}
