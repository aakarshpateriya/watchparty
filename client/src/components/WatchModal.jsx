import { useEffect, useState } from "react";
import { Film, X, Clock } from "lucide-react";
import { parseMedia } from "../lib/media";

const shorten = (raw) => {
  try {
    const u = new URL(raw);
    return (u.hostname.replace(/^www\./, "") + u.pathname + u.search).slice(0, 52);
  } catch {
    return raw.slice(0, 52);
  }
};

export default function WatchModal({ onStart, onClose, onLoadHistory }) {
  const [url, setUrl] = useState("");
  const [err, setErr] = useState("");
  const [history, setHistory] = useState([]);

  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    let alive = true;
    onLoadHistory?.().then((rows) => alive && setHistory(rows));
    return () => { alive = false; };
  }, [onLoadHistory]);

  const submit = (e) => {
    e.preventDefault();
    if (!parseMedia(url)) {
      setErr("That doesn't look like a valid link. It must start with http:// or https://");
      return;
    }
    onStart(url.trim());
  };

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <form className="modal" onSubmit={submit} onMouseDown={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <div className="brand"><div className="brand-icon"><Film size={20} /></div> Pick something to watch</div>
          <button type="button" className="pbtn" onClick={onClose}><X size={18} /></button>
        </div>

        <input
          className="input"
          autoFocus
          placeholder="Paste a YouTube or direct video link…"
          value={url}
          onChange={(e) => { setUrl(e.target.value); setErr(""); }}
        />
        {err && <div className="error">{err}</div>}

        <button className="btn-primary" type="submit">Start watching together</button>

        {history.length > 0 && (
          <div className="hist">
            <div className="hist-title"><Clock size={14} /> Recently watched in this room</div>
            {history.map((h) => (
              <button type="button" key={h.url} className="hist-item" onClick={() => onStart(h.url)}>
                <span>{shorten(h.url)}</span>
                <small>by {h.started_by}</small>
              </button>
            ))}
          </div>
        )}

        <ul className="hints">
          <li><b>YouTube</b>: any normal watch link</li>
          <li><b>Direct files</b>: links ending in .mp4 or .webm</li>
          <li><b>Streams</b>: links ending in .m3u8 (HLS)</li>
          <li>Netflix, Prime, Hotstar etc. block embedding, so they won't work here.</li>
        </ul>
      </form>
    </div>
  );
}