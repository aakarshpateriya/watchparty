import { useEffect, useState } from "react";
import { Film, X } from "lucide-react";
import { parseMedia } from "../lib/media";

export default function WatchModal({ onStart, onClose }) {
  const [url, setUrl] = useState("");
  const [err, setErr] = useState("");

  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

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

        <ul className="hints">
          <li><b>YouTube</b>: any normal watch link</li>
          <li><b>Direct files</b>: links ending in .mp4 or .webm</li>
          <li><b>Streams</b>: links ending in .m3u8 (HLS)</li>
          <li>Netflix, Prime, Hotstar etc. block embedding, so they won't work here.</li>
        </ul>

        <button className="btn-primary" type="submit">Start watching together</button>
      </form>
    </div>
  );
}