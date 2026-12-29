import { useState, type FormEvent } from "react";
import { Film, Plus, LogIn, Radio, Subtitles, Users } from "lucide-react";
import { SERVER_URL } from "../config";

const cleanCode = (raw: string): string =>
  raw.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);

interface LandingProps {
  initialCode?: string;
  onEnter: (code: string, name: string) => void;
}

export default function Landing({ initialCode = "", onEnter }: LandingProps) {
  const [name, setName] = useState(() => localStorage.getItem("wp:name") || "");
  const [code, setCode] = useState(() => cleanCode(initialCode));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const needName = (): boolean => {
    if (!name.trim()) {
      setError("Please enter your name first.");
      return false;
    }
    localStorage.setItem("wp:name", name.trim());
    return true;
  };

  const create = async () => {
    if (!needName()) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`${SERVER_URL}/api/rooms`, { method: "POST" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as { code: string };
      onEnter(data.code, name.trim());
    } catch {
      setError("Can't reach the server. Please make sure the backend is running.");
    } finally {
      setBusy(false);
    }
  };

  const join = async (e: FormEvent) => {
    e.preventDefault();
    if (!needName()) return;
    if (code.length < 6) {
      setError("Room keys have 6 characters.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`${SERVER_URL}/api/rooms/${code}`);
      const data = (await res.json()) as { exists?: boolean; full?: boolean; locked?: boolean };
      if (!data.exists) setError("No room with that key. Double-check it.");
      else if (data.locked) setError("This room is locked by the host.");
      else if (data.full) setError("That room is full (max 5 people).");
      else onEnter(code, name.trim());
    } catch {
      setError("Can't reach the server. Please make sure the backend is running.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="landing">
      <div className="landing-shell">
        <div className="landing-card">
          <div className="brand">
            <div className="brand-icon">
              <Film size={20} />
            </div>
            <span>WatchParty</span>
          </div>

          <h1 className="hero-title">Private screening room for your crew.</h1>
          <p className="tagline">
            Video call with up to 5 friends and watch YouTube, HLS streams, or local movie files
            in frame-accurate sync.
          </p>

          <div className="field">
            <label htmlFor="wp-name">Your name</label>
            <input
              id="wp-name"
              className="input"
              placeholder="e.g. Aarav"
              value={name}
              maxLength={24}
              onChange={(e) => setName(e.target.value)}
            />
          </div>

          <button className="btn-primary" onClick={() => void create()} disabled={busy}>
            <Plus size={18} /> Create a room
          </button>

          <div className="divider">or join with a 6-character key</div>

          <form className="join-row" onSubmit={(e) => void join(e)}>
            <input
              className="input"
              aria-label="Room key"
              placeholder="ABC123"
              value={code}
              onChange={(e) => setCode(cleanCode(e.target.value))}
            />
            <button className="btn-ghost" type="submit" disabled={busy}>
              <LogIn size={17} /> Join
            </button>
          </form>

          {error && <div className="error">{error}</div>}
          {busy && <div className="hint">Connecting to room…</div>}
        </div>

        <aside className="landing-preview" aria-hidden="true">
          <div className="preview-head">
            <span className="preview-pill">
              <Radio size={13} /> P2P Mesh · Synced
            </span>
            <span className="preview-code">ROOM · 7K9P2M</span>
          </div>
          <div className="preview-stage">
            <div className="preview-screen">
              <div className="preview-play-badge">1.0x · 42:18 / 01:54:00</div>
              <div className="preview-timeline">
                <div className="preview-progress" />
              </div>
            </div>
            <div className="preview-tiles">
              <div className="preview-mini">Aarav</div>
              <div className="preview-mini">Maya</div>
              <div className="preview-mini">Dev</div>
            </div>
          </div>
          <div className="preview-specs">
            <div className="spec-item">
              <Users size={15} />
              <div>
                <strong>Up to 5 peers</strong>
                <span>Pre-join lobby, VAD &amp; push-to-talk</span>
              </div>
            </div>
            <div className="spec-item">
              <Subtitles size={15} />
              <div>
                <strong>Any source + .SRT/.VTT</strong>
                <span>YouTube, HLS, MP4, or direct local P2P</span>
              </div>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
