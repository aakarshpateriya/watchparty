import type { ReactionEvent } from "../types/room";

export default function ReactionsOverlay({ reactions }: { reactions: ReactionEvent[] }) {
  if (reactions.length === 0) return null;

  return (
    <div className="reactions-overlay" aria-hidden="true">
      {reactions.map((r, idx) => (
        <div
          key={r.id}
          className="floating-reaction"
          style={{ right: `${18 + (idx % 4) * 28}px` }}
        >
          <span className="emoji">{r.emoji}</span>
          <small>{r.senderName}</small>
        </div>
      ))}
    </div>
  );
}
