import { useEffect, useRef, useState, type FormEvent } from "react";
import { Send, X } from "lucide-react";
import type { ChatMessage } from "../types/room";

const QUICK_EMOJIS = ["❤️", "😂", "🔥", "👏", "😮"];

interface ChatPanelProps {
  messages: ChatMessage[];
  selfId: string | null;
  onSend: (text: string) => void;
  onReact: (emoji: string) => void;
  onClose: () => void;
}

export default function ChatPanel({
  messages,
  selfId,
  onSend,
  onReact,
  onClose,
}: ChatPanelProps) {
  const [text, setText] = useState("");
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed) return;
    onSend(trimmed);
    setText("");
  };

  return (
    <aside className="chat-panel" aria-label="Room chat">
      <div className="chat-head">
        <span>Room Chat</span>
        <button type="button" className="pbtn" aria-label="Close chat" onClick={onClose}>
          <X size={16} />
        </button>
      </div>

      <div className="chat-messages">
        {messages.length === 0 ? (
          <div className="chat-empty">No messages yet. Say hello!</div>
        ) : (
          messages.map((m) => (
            <div key={m.id} className={`chat-msg ${m.senderId === selfId ? "self" : ""}`}>
              <div className="chat-meta">{m.senderName}</div>
              <div className="chat-bubble">{m.text}</div>
            </div>
          ))
        )}
        <div ref={endRef} />
      </div>

      <div className="reaction-bar">
        {QUICK_EMOJIS.map((emoji) => (
          <button
            key={emoji}
            type="button"
            className="reaction-btn"
            onClick={() => onReact(emoji)}
            title={`React ${emoji}`}
          >
            {emoji}
          </button>
        ))}
      </div>

      <form className="chat-form" onSubmit={submit}>
        <input
          className="input"
          placeholder="Message the room…"
          maxLength={500}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <button type="submit" className="pbtn" aria-label="Send message">
          <Send size={16} />
        </button>
      </form>
    </aside>
  );
}
