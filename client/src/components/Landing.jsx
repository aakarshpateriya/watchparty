import { useState } from "react";
import { Film, Plus, LogIn } from "lucide-react";
import { SERVER_URL } from "../config";

const cleanCode = (s) => s.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);

export default function Landing({ initialCode, onEnter }) {
  const [name, setName] = useState(() => localStorage.getItem("wp:name") || "");
  const [code, setCode] = useState(cleanCode(initialCode || ""));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const needName = () => {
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
      const data = await res.json();
      onEnter(data.code, name.trim());
    } catch {
      setError("Can't reach the server. Is it running on port 4000?");
    } finally {
      setBusy(false);
    }
  };

  const join = async (e) => {
    e.preventDefault();
    if (!needName()) return;
    if (code.length < 6) return setError("Room keys have 6 characters.");
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`${SERVER_URL}/api/rooms/${code}`);
      const data = await res.json();
      if (!data.exists) setError("No room with that key. Double-check it.");
      else if (data.full) setError("That room is full (max 5 people).");
      else onEnter(code, name.trim());
    } catch {
      setError("Can't reach the server. Is it running on port 4000?");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="landing">
      <div className="landing-card">
        <div className="brand">
          <div className="brand-icon"><Film size={22} /></div>
          WatchParty
        </div>
        <p className="tagline">
          Video call with up to 5 friends and watch movies together, perfectly in sync.
        </p>

        <div className="field">
          <label>Your name</label>
          <input
            className="input"
            placeholder="e.g. Aarav"
            value={name}
            maxLength={24}
            onChange={(e) => setName(e.target.value)}
          />
        </div>

        <button className="btn-primary" onClick={create} disabled={busy}>
          <Plus size={18} /> Create a room
        </button>

        <div className="divider">or join with a key</div>

        <form className="join-row" onSubmit={join}>
          <input
            className="input"
            placeholder="ABC123"
            value={code}
            onChange={(e) => setCode(cleanCode(e.target.value))}
          />
          <button className="btn-ghost" type="submit" disabled={busy}>
            <LogIn size={18} /> Join
          </button>
        </form>

        {error && <div className="error">{error}</div>}
        {busy && <div className="hint">Connecting… the free server can take up to a minute to wake up.</div>}
      </div>
    </div>
  );
}