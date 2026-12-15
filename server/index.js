import "dotenv/config"; // must stay the first import
import express from "express";
import http from "http";
import cors from "cors";
import crypto from "crypto";
import { Server } from "socket.io";
import {
  initDb, isDbReady, saveRoom, touchRoom, roomExistsInDb, addHistory, getHistory, purgeOldRooms,
} from "./db.js";

const PORT = process.env.PORT || 4000;
const ORIGINS = (process.env.CLIENT_ORIGIN || "http://localhost:5173").split(",");
const MAX_USERS = 5;
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

await initDb();

const app = express();
app.use(cors({ origin: ORIGINS }));
app.use(express.json());

const server = http.createServer(app);
const io = new Server(server, { cors: { origin: ORIGINS } });

/** Live state stays in memory (fast). Postgres remembers rooms + history. */
const rooms = new Map();

const newRoom = (code) => ({
  code, hostId: null, members: new Map(), emptySince: Date.now(), watch: null,
});

function genCode() {
  let code;
  do {
    code = Array.from(crypto.randomBytes(6), (b) => ALPHABET[b % ALPHABET.length]).join("");
  } while (rooms.has(code));
  return code;
}

const normCode = (c) => String(c || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);

// Memory first; otherwise revive the room from the database (e.g. after a restart)
async function getRoom(code) {
  if (code.length !== 6) return null;
  let room = rooms.get(code);
  if (room) return room;
  if (!(await roomExistsInDb(code))) return null;
  room = rooms.get(code); // re-check: someone may have revived it while we waited
  if (!room) {
    room = newRoom(code);
    rooms.set(code, room);
  }
  return room;
}

function snapshot(room) {
  const w = room?.watch;
  if (!w) return null;
  const time = w.playing ? w.time + (Date.now() - w.updatedAt) / 1000 : w.time;
  return { url: w.url, playing: w.playing, time };
}

function hostRoom(socket) {
  const room = rooms.get(socket.data.code);
  return room && room.hostId === socket.id ? room : null;
}

/* ---------- REST ---------- */
app.get("/health", (_, res) => res.json({ ok: true, db: isDbReady() }));

// ---- ICE servers (STUN + TURN) for WebRTC ----
const STUN = [{ urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] }];
let iceCache = { at: 0, servers: STUN };

app.get("/api/ice", async (_, res) => {
  const url = process.env.TURN_CREDENTIALS_URL;
  if (!url) return res.json({ iceServers: STUN });
  if (Date.now() - iceCache.at < 10 * 60 * 1000) return res.json({ iceServers: iceCache.servers });
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (!r.ok) throw new Error(`TURN API answered ${r.status}`);
    const turn = await r.json();
    iceCache = { at: Date.now(), servers: [...STUN, ...(Array.isArray(turn) ? turn : [])] };
  } catch (e) {
    console.error("[ice]", e.message);
    iceCache = { at: Date.now() - 9 * 60 * 1000, servers: STUN }; // fall back to STUN, retry in ~1 min
  }
  res.json({ iceServers: iceCache.servers });
});

app.post("/api/rooms", async (_, res) => {
  const code = genCode();
  rooms.set(code, newRoom(code));
  await saveRoom(code);
  res.json({ code });
});

app.get("/api/rooms/:code", async (req, res) => {
  const room = await getRoom(normCode(req.params.code));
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
    room.watch = null;
    room.emptySince = Date.now();
  } else if (room.hostId === socket.id) {
    room.hostId = room.members.keys().next().value;
    io.to(code).emit("host:changed", { hostId: room.hostId });
  }
}

io.on("connection", (socket) => {
  socket.on("room:join", async (payload, ack) => {
    if (typeof ack !== "function") return;
    leaveRoom(socket);

    const code = normCode(payload?.code);
    const name = String(payload?.name || "").trim().slice(0, 24) || "Guest";
    const room = await getRoom(code);

    if (socket.disconnected) return; // left while we were checking the database
    if (!room) return ack({ ok: false, error: "Room not found. Check the key and try again." });
    if (room.members.size >= MAX_USERS) return ack({ ok: false, error: "This room is full (max 5 people)." });

    const peers = [...room.members.entries()].map(([id, m]) => ({ id, name: m.name }));

    room.members.set(socket.id, { name, joinedAt: Date.now() });
    room.emptySince = null;
    if (!room.hostId) room.hostId = socket.id;

    socket.join(code);
    socket.data.code = code;
    socket.to(code).emit("peer:joined", { id: socket.id, name });
    touchRoom(code);

    ack({ ok: true, selfId: socket.id, hostId: room.hostId, peers, watch: snapshot(room) });
  });

  socket.on("signal", ({ to, data } = {}) => {
    const code = socket.data.code;
    if (!code || !to) return;
    if (!io.sockets.adapter.rooms.get(code)?.has(to)) return;
    io.to(to).emit("signal", { from: socket.id, data });
  });

  /* ----- Watch party ----- */
  socket.on("watch:set", (payload) => {
    const room = hostRoom(socket);
    if (!room) return;
    const url = String(payload?.url || "").trim();
    try {
      const u = new URL(url);
      if (!/^https?:$/.test(u.protocol) || url.length > 2048) return;
    } catch {
      return;
    }
    room.watch = { url, playing: false, time: 0, updatedAt: Date.now() };
    io.to(room.code).emit("watch:update", snapshot(room));

    addHistory(room.code, url, room.members.get(socket.id)?.name || "Host");
    touchRoom(room.code);
  });

  socket.on("watch:control", (payload) => {
    const room = hostRoom(socket);
    if (!room || !room.watch) return;
    const time = Number(payload?.time);
    if (!Number.isFinite(time) || time < 0) return;
    room.watch.playing = !!payload?.playing;
    room.watch.time = time;
    room.watch.updatedAt = Date.now();
    socket.to(room.code).emit("watch:update", snapshot(room));
  });

  socket.on("watch:close", () => {
    const room = hostRoom(socket);
    if (!room) return;
    room.watch = null;
    io.to(room.code).emit("watch:update", null);
  });

  socket.on("watch:sync", (ack) => {
    if (typeof ack !== "function") return;
    ack(snapshot(rooms.get(socket.data.code)));
  });

  socket.on("watch:history", async (ack) => {
    if (typeof ack !== "function") return;
    const code = socket.data.code;
    ack(code ? await getHistory(code) : []);
  });

  socket.on("room:leave", () => leaveRoom(socket));
  socket.on("disconnect", () => leaveRoom(socket));
});

// Free memory of empty rooms (the database still remembers them)
setInterval(() => {
  const now = Date.now();
  for (const [code, room] of rooms) {
    if (room.members.size === 0 && room.emptySince && now - room.emptySince > 2 * 60 * 1000) {
      rooms.delete(code);
    }
  }
}, 30 * 1000);

// Once an hour: delete rooms unused for 30 days
setInterval(() => purgeOldRooms(), 60 * 60 * 1000);

server.listen(PORT, () => console.log(`WatchParty server running on http://localhost:${PORT}`));