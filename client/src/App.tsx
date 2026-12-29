import { useState } from "react";
import Landing from "./components/Landing";
import LobbyModal from "./components/LobbyModal";
import Room from "./components/Room";
import type { MediaPreferences } from "./types/room";

interface Session {
  code: string;
  name: string;
  prefs: MediaPreferences;
}

export default function App() {
  const [pending, setPending] = useState<{ code: string; name: string } | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const initialCode = new URLSearchParams(window.location.search).get("room") || "";

  const startLobby = (code: string, name: string) => {
    setPending({ code, name });
  };

  const enter = (prefs: MediaPreferences) => {
    if (!pending) return;
    window.history.replaceState(null, "", `?room=${pending.code}`);
    setSession({ code: pending.code, name: pending.name, prefs });
    setPending(null);
  };

  const leave = () => {
    window.history.replaceState(null, "", window.location.pathname);
    setSession(null);
  };

  return (
    <>
      <div className="bg-glow" />
      {session ? (
        <Room
          code={session.code}
          name={session.name}
          prefs={session.prefs}
          onLeave={leave}
        />
      ) : (
        <Landing initialCode={initialCode} onEnter={startLobby} />
      )}
      {pending && (
        <LobbyModal
          code={pending.code}
          name={pending.name}
          onCancel={() => setPending(null)}
          onJoin={enter}
        />
      )}
    </>
  );
}
