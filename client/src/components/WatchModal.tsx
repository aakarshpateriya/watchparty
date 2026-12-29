import { useEffect, useRef, useState, type FormEvent } from "react";
import { Film, X, Clock, ListPlus, Trash2, ThumbsUp, Upload } from "lucide-react";
import { parseMedia } from "../lib/media";
import type { QueueItem, WatchHistoryItem } from "../types/room";

const shorten = (raw: string): string => {
  try {
    const u = new URL(raw);
    return (u.hostname.replace(/^www\./, "") + u.pathname + u.search).slice(0, 52);
  } catch {
    return raw.slice(0, 52);
  }
};

interface WatchModalProps {
  isHost: boolean;
  selfId: string | null;
  queue: QueueItem[];
  onStart: (url: string, subtitleUrl?: string) => void;
  onStartLocal?: (file: File, subtitleFile?: File) => void;
  onAddQueue: (url: string, subtitleUrl?: string) => void;
  onRemoveQueue: (id: string) => void;
  onVoteQueue: (id: string) => void;
  onClose: () => void;
  onLoadHistory?: () => Promise<WatchHistoryItem[]>;
}

export default function WatchModal({
  isHost,
  selfId,
  queue,
  onStart,
  onStartLocal,
  onAddQueue,
  onRemoveQueue,
  onVoteQueue,
  onClose,
  onLoadHistory,
}: WatchModalProps) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const subFileRef = useRef<HTMLInputElement | null>(null);
  const [localSubFile, setLocalSubFile] = useState<File | undefined>(undefined);
  const [url, setUrl] = useState("");
  const [subtitleUrl, setSubtitleUrl] = useState("");
  const [err, setErr] = useState("");
  const [history, setHistory] = useState<WatchHistoryItem[]>([]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    let alive = true;
    void onLoadHistory?.().then((rows) => {
      if (alive) setHistory(rows);
    });
    return () => {
      alive = false;
    };
  }, [onLoadHistory]);

  const validate = (): { cleanUrl: string; cleanSub?: string } | null => {
    if (!parseMedia(url)) {
      setErr("That doesn't look like a valid link. It must start with http:// or https://");
      return null;
    }
    const cleanSub = subtitleUrl.trim();
    if (cleanSub) {
      try {
        const u = new URL(cleanSub);
        if (u.protocol !== "http:" && u.protocol !== "https:") {
          setErr("Subtitle URL must start with http:// or https://");
          return null;
        }
      } catch {
        setErr("Subtitle URL isn't valid.");
        return null;
      }
    }
    return { cleanUrl: url.trim(), cleanSub: cleanSub || undefined };
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const valid = validate();
    if (!valid) return;
    if (isHost) {
      onStart(valid.cleanUrl, valid.cleanSub);
    } else {
      onAddQueue(valid.cleanUrl, valid.cleanSub);
      setUrl("");
      setSubtitleUrl("");
    }
  };

  const addToQueue = () => {
    const valid = validate();
    if (!valid) return;
    onAddQueue(valid.cleanUrl, valid.cleanSub);
    setUrl("");
    setSubtitleUrl("");
  };

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <form className="modal" onSubmit={submit} onMouseDown={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <div className="brand">
            <div className="brand-icon">
              <Film size={20} />
            </div>
            Pick something to watch
          </div>
          <button type="button" className="pbtn" aria-label="Close modal" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <input
          className="input"
          autoFocus
          placeholder="Paste a YouTube, .mp4, or .m3u8 link…"
          value={url}
          onChange={(e) => {
            setUrl(e.target.value);
            setErr("");
          }}
        />
        <input
          className="input"
          placeholder="Optional .vtt subtitle URL (for direct/HLS video)"
          value={subtitleUrl}
          onChange={(e) => {
            setSubtitleUrl(e.target.value);
            setErr("");
          }}
        />
        {err && <div className="error">{err}</div>}

        <div className="modal-actions">
          {isHost && (
            <button className="btn-primary" type="submit">
              Play now
            </button>
          )}
          <button
            className={isHost ? "btn-ghost" : "btn-primary"}
            type={isHost ? "button" : "submit"}
            onClick={isHost ? addToQueue : undefined}
          >
            <ListPlus size={17} /> Add to queue
          </button>
        </div>

        {isHost && onStartLocal && (
          <div className="modal-actions">
            <input
              ref={fileRef}
              type="file"
              accept="video/*,.mkv,.mov,.avi,.m4v,.flv,.wmv,.ts,.ogv"
              style={{ display: "none" }}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) onStartLocal(file, localSubFile);
              }}
            />
            <input
              ref={subFileRef}
              type="file"
              accept=".vtt,.srt,text/vtt"
              style={{ display: "none" }}
              onChange={(e) => {
                const file = e.target.files?.[0];
                setLocalSubFile(file);
              }}
            />
            <button
              type="button"
              className="btn-ghost"
              style={{ justifyContent: "center", padding: "12px 14px" }}
              onClick={() => fileRef.current?.click()}
            >
              <Upload size={16} /> Stream local video
            </button>
            <button
              type="button"
              className="btn-ghost"
              style={{ flex: "0 0 auto", padding: "12px 14px" }}
              onClick={() => subFileRef.current?.click()}
              title="Optional .srt or .vtt subtitle file"
            >
              {localSubFile ? `Sub: ${localSubFile.name.slice(0, 12)}` : "+ .SRT/.VTT"}
            </button>
          </div>
        )}

        {queue.length > 0 && (
          <div className="hist">
            <div className="hist-title">
              <ListPlus size={14} /> Up next ({queue.length})
            </div>
            {queue.map((item) => {
              const voted = selfId !== null && item.votes.includes(selfId);
              return (
                <div key={item.id} className="hist-item queue-row">
                  <span>{shorten(item.url)}</span>
                  <div className="queue-meta">
                    <small>by {item.addedBy}</small>
                    <button
                      type="button"
                      className={`pbtn ${voted ? "main" : ""}`}
                      aria-label="Vote for queued item"
                      onClick={() => onVoteQueue(item.id)}
                      title="Vote to play next"
                    >
                      <ThumbsUp size={13} />
                    </button>
                    <small>{item.votes.length}</small>
                    <button
                      type="button"
                      className="pbtn"
                      aria-label="Remove from queue"
                      onClick={() => onRemoveQueue(item.id)}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {history.length > 0 && (
          <div className="hist">
            <div className="hist-title">
              <Clock size={14} /> Recently watched in this room
            </div>
            {history.map((h) => (
              <button
                type="button"
                key={h.url}
                className="hist-item"
                onClick={() => (isHost ? onStart(h.url) : onAddQueue(h.url))}
              >
                <span>{shorten(h.url)}</span>
                <small>by {h.started_by}</small>
              </button>
            ))}
          </div>
        )}

        <ul className="hints">
          <li>
            <b>YouTube</b>: any normal watch link
          </li>
          <li>
            <b>Direct files</b>: links ending in .mp4 or .webm
          </li>
          <li>
            <b>Streams</b>: links ending in .m3u8 (HLS)
          </li>
          <li>Netflix, Prime, Hotstar etc. block embedding, so they won't work here.</li>
        </ul>
      </form>
    </div>
  );
}
