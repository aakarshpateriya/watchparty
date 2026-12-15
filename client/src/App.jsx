import { useState } from "react";
import Landing from "./components/Landing";
import Room from "./components/Room";

export default function App() {
  const [session, setSession] = useState(null); // { code, name }
  const initialCode = new URLSearchParams(window.location.search).get("room") || "";

  const enter = (code, name) => {
    window.history.replaceState(null, "", `?room=${code}`);
    setSession({ code, name });
  };

  const leave = () => {
    window.history.replaceState(null, "", window.location.pathname);
    setSession(null);
  };

  return (
    <>
      <div className="bg-glow" />
      {session ? (
        <Room code={session.code} name={session.name} onLeave={leave} />
      ) : (
        <Landing initialCode={initialCode} onEnter={enter} />
      )}
    </>
  );
}