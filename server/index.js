import express from "express";
import http from "http";
import cors from "cors";
import crypto from "crypto";
import { Server } from "socket.io";

const PORT = process.env.PORT || 4000 || "https://3pmtnwbd-4000.inc1.devtunnels.ms/";
const ORIGINS = (process.env.CLIENT_ORIGIN || "http://localhost:5173").split(",");
const MAX_USERS = 5;
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O/1/I confusion

const app = express();
app.use(cors({ origin: ORIGINS }));
app.use(express.json());

const server = http.createServer(app);
const io = new Server(server, { cors: { origin: ORIGINS } });

/**
 * rooms: Map<code, { code, hostId, members: Map<socketId, {name, joinedAt}>, emptySince }>
 * (in memory for now; Postgres comes in step 3)
 */
const rooms = new Map();

function genCode() {
  let code;
  do {
    code = Array.from(crypto.randomBytes(6), (b) => ALPHABET[b % ALPHABET.length]).join("");
  } while (rooms.has(code));
  return code;
}

const normCode = (c) => String(c || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);

/* ---------- REST ---------- */
app.get("/health", (_, res) => res.json({ ok: true }));

app.post("/api/rooms", (_, res) => {
  const code = genCode();
  rooms.set(code, { code, hostId: null, members: new Map(), emptySince: Date.now() });
  res.json({ code });
});

app.get("/api/rooms/:code", (req, res) => {
  const room = rooms.get(normCode(req.params.code));
  if (!room) return res.json({ exists: false });
  res.json({ exists: true, count: room.members.size, full: room.members.size >= MAX_USERS });
});

/* ---------- Realtime ---------- */
function leaveRoom(socket) {
  const code = socket.data.code;
  if (!code) return;
  socket.data.code = null;
  socket.leave(code);

  const room = rooms.get(code);
  if (!room) return;

  room.members.delete(socket.id);
  io.to(code).emit("peer:left", { id: socket.id });

  if (room.members.size === 0) {
    room.hostId = null;
    room.emptySince = Date.now();
  } else if (room.hostId === socket.id) {
    room.hostId = room.members.keys().next().value; // oldest member becomes host
    io.to(code).emit("host:changed", { hostId: room.hostId });
  }
}

io.on("connection", (socket) => {
  socket.on("room:join", (payload, ack) => {
    if (typeof ack !== "function") return;
    leaveRoom(socket);

    const code = normCode(payload?.code);
    const name = String(payload?.name || "").trim().slice(0, 24) || "Guest";
    const room = rooms.get(code);

    if (!room) return ack({ ok: false, error: "Room not found. Check the key and try again." });
    if (room.members.size >= MAX_USERS) return ack({ ok: false, error: "This room is full (max 5 people)." });

    const peers = [...room.members.entries()].map(([id, m]) => ({ id, name: m.name }));

    room.members.set(socket.id, { name, joinedAt: Date.now() });
    room.emptySince = null;
    if (!room.hostId) room.hostId = socket.id; // first one in is the host

    socket.join(code);
    socket.data.code = code;
    socket.to(code).emit("peer:joined", { id: socket.id, name });

    ack({ ok: true, selfId: socket.id, hostId: room.hostId, peers });
  });

  // WebRTC signaling relay (offer / answer / ICE)
  socket.on("signal", ({ to, data } = {}) => {
    const code = socket.data.code;
    if (!code || !to) return;
    if (!io.sockets.adapter.rooms.get(code)?.has(to)) return; // same room only
    io.to(to).emit("signal", { from: socket.id, data });
  });

  socket.on("room:leave", () => leaveRoom(socket));
  socket.on("disconnect", () => leaveRoom(socket));
});

// Delete rooms that have been empty for more than 2 minutes
setInterval(() => {
  const now = Date.now();
  for (const [code, room] of rooms) {
    if (room.members.size === 0 && room.emptySince && now - room.emptySince > 2 * 60 * 1000) {
      rooms.delete(code);
    }
  }
}, 30 * 1000);

server.listen(PORT, () => console.log(`WatchParty server running on http://localhost:${PORT}`));