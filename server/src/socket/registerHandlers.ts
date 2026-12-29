import crypto from "node:crypto";
import type { Server, Socket } from "socket.io";
import { z } from "zod";
import type { ChatMessage, Room, RoomRepository } from "../types/index.js";
import { getWatchSnapshot, normalizeRoomCode, type RoomManager } from "../services/roomManager.js";

const httpUrlSchema = z
  .string()
  .trim()
  .max(2048)
  .refine((val) => {
    try {
      const parsed = new URL(val);
      return parsed.protocol === "http:" || parsed.protocol === "https:";
    } catch {
      return false;
    }
  });

const joinSchema = z.object({
  code: z.string().min(1),
  name: z.string().optional(),
  micOn: z.boolean().optional(),
  camOn: z.boolean().optional(),
});

const watchUrlSchema = z
  .string()
  .trim()
  .max(2048)
  .refine((val) => {
    if (val.startsWith("local://")) {
      return val.length > "local://".length && val.length <= 256;
    }
    try {
      const parsed = new URL(val);
      return parsed.protocol === "http:" || parsed.protocol === "https:";
    } catch {
      return false;
    }
  });

const signalSchema = z.object({
  to: z.string().min(1),
  channel: z.enum(["call", "watch"]).optional(),
  data: z.record(z.unknown()),
});

const permSchema = z.object({
  id: z.string().min(1),
  allowed: z.boolean(),
});

const mediaStateSchema = z.object({
  micOn: z.boolean().optional(),
  camOn: z.boolean().optional(),
  screenSharing: z.boolean().optional(),
});

const watchSetSchema = z.object({
  url: watchUrlSchema,
  subtitleUrl: httpUrlSchema.optional(),
});

const watchControlSchema = z.object({
  playing: z.boolean(),
  time: z.number().finite().min(0),
  rate: z.number().finite().min(0.25).max(2).optional(),
});

const chatSchema = z.object({
  text: z.string().trim().min(1).max(500),
});

const reactionSchema = z.object({
  emoji: z.string().trim().min(1).max(8),
});

const lockSchema = z.object({
  locked: z.boolean(),
});

const targetIdSchema = z.object({
  id: z.string().min(1),
});

const queueRemoveSchema = z.object({
  id: z.string().min(1),
});

export function registerSocketHandlers(
  io: Server,
  roomManager: RoomManager,
  repo: RoomRepository
): void {
  const createRateGuard = (maxPerWindow: number, windowMs: number) => {
    const hits = new Map<string, { count: number; resetAt: number }>();
    return (socketId: string): boolean => {
      const now = Date.now();
      const entry = hits.get(socketId);
      if (!entry || now >= entry.resetAt) {
        hits.set(socketId, { count: 1, resetAt: now + windowMs });
        return true;
      }
      if (entry.count >= maxPerWindow) return false;
      entry.count += 1;
      return true;
    };
  };

  const allowChat = createRateGuard(15, 10_000);
  const allowReaction = createRateGuard(20, 10_000);
  const allowControl = createRateGuard(30, 10_000);
  const sendPerms = (room: Room) => {
    io.to(room.code).emit("perm:update", { controllers: [...room.controllers] });
  };

  const sendQueue = (room: Room) => {
    io.to(room.code).emit("queue:update", { queue: room.queue });
  };

  function leaveRoom(socket: Socket): void {
    const code = socket.data.code as string | undefined;
    if (!code) return;

    socket.data.code = undefined;
    void socket.leave(code);

    const result = roomManager.removeMember(code, socket.id);
    if (!result) return;

    io.to(code).emit("peer:left", { id: socket.id });

    if (result.hostChanged) {
      io.to(code).emit("host:changed", { hostId: result.room.hostId });
    }
    if (result.permsChanged) {
      sendPerms(result.room);
    }
  }

  io.on("connection", (socket) => {
    socket.on("room:join", async (payload: unknown, ack?: (res: unknown) => void) => {
      if (typeof ack !== "function") return;
      leaveRoom(socket);

      const parsed = joinSchema.safeParse(payload);
      if (!parsed.success) {
        ack({ ok: false, error: "Invalid room join request." });
        return;
      }

      const code = normalizeRoomCode(parsed.data.code);
      const name = (parsed.data.name ?? "").trim().slice(0, 24) || "Guest";
      const micOn = parsed.data.micOn ?? true;
      const camOn = parsed.data.camOn ?? true;

      const room = await roomManager.getRoom(code);
      if (socket.disconnected) return;

      if (!room) {
        ack({ ok: false, error: "Room not found. Check the key and try again." });
        return;
      }
      if (room.locked) {
        ack({ ok: false, error: "This room is locked by the host." });
        return;
      }
      if (room.members.size >= roomManager.MAX_USERS) {
        ack({ ok: false, error: "This room is full (max 5 people)." });
        return;
      }

      const peers = roomManager.listPeers(room);
      roomManager.addMember(room, socket.id, name, micOn, camOn);

      await socket.join(code);
      socket.data.code = code;
      socket.to(code).emit("peer:joined", { id: socket.id, name, micOn, camOn, screenSharing: false });
      void repo.touchRoom(code);

      ack({
        ok: true,
        selfId: socket.id,
        hostId: room.hostId,
        locked: room.locked,
        peers,
        watch: getWatchSnapshot(room),
        queue: room.queue,
        controllers: [...room.controllers],
      });
    });

    socket.on("signal", (payload: unknown) => {
      const code = socket.data.code as string | undefined;
      if (!code) return;
      const parsed = signalSchema.safeParse(payload);
      if (!parsed.success) return;
      const { to, channel, data } = parsed.data;
      if (!io.sockets.adapter.rooms.get(code)?.has(to)) return;
      io.to(to).emit("signal", { from: socket.id, channel: channel ?? "call", data });
    });

    socket.on("media:state", (payload: unknown) => {
      const room = roomManager.getActiveRoom(socket.data.code as string | undefined);
      if (!room) return;
      const member = room.members.get(socket.id);
      if (!member) return;

      const parsed = mediaStateSchema.safeParse(payload);
      if (!parsed.success) return;

      if (typeof parsed.data.micOn === "boolean") member.micOn = parsed.data.micOn;
      if (typeof parsed.data.camOn === "boolean") member.camOn = parsed.data.camOn;
      if (typeof parsed.data.screenSharing === "boolean") {
        member.screenSharing = parsed.data.screenSharing;
      }

      socket.to(room.code).emit("peer:media", {
        id: socket.id,
        micOn: member.micOn,
        camOn: member.camOn,
        screenSharing: member.screenSharing,
      });
    });

    socket.on("perm:set", (payload: unknown) => {
      const room = roomManager.getHostRoom(socket.data.code as string | undefined, socket.id);
      if (!room) return;
      const parsed = permSchema.safeParse(payload);
      if (!parsed.success) return;

      const { id, allowed } = parsed.data;
      if (id === socket.id || !room.members.has(id)) return;
      if (allowed) room.controllers.add(id);
      else room.controllers.delete(id);
      sendPerms(room);
    });

    socket.on("room:lock", (payload: unknown) => {
      const room = roomManager.getHostRoom(socket.data.code as string | undefined, socket.id);
      if (!room) return;
      const parsed = lockSchema.safeParse(payload);
      if (!parsed.success) return;
      room.locked = parsed.data.locked;
      io.to(room.code).emit("room:locked", { locked: room.locked });
    });

    socket.on("host:transfer", (payload: unknown) => {
      const room = roomManager.getHostRoom(socket.data.code as string | undefined, socket.id);
      if (!room) return;
      const parsed = targetIdSchema.safeParse(payload);
      if (!parsed.success) return;
      if (roomManager.transferHost(room, parsed.data.id)) {
        io.to(room.code).emit("host:changed", { hostId: room.hostId });
        sendPerms(room);
      }
    });

    socket.on("room:kick", (payload: unknown) => {
      const room = roomManager.getHostRoom(socket.data.code as string | undefined, socket.id);
      if (!room) return;
      const parsed = targetIdSchema.safeParse(payload);
      if (!parsed.success) return;
      const targetId = parsed.data.id;
      if (targetId === socket.id || !room.members.has(targetId)) return;

      const targetSocket = io.sockets.sockets.get(targetId);
      if (targetSocket) {
        targetSocket.emit("room:kicked", { reason: "You were removed by the host." });
        leaveRoom(targetSocket);
      }
    });

    socket.on("chat:send", (payload: unknown) => {
      if (!allowChat(socket.id)) return;
      const room = roomManager.getActiveRoom(socket.data.code as string | undefined);
      if (!room) return;
      const member = room.members.get(socket.id);
      if (!member) return;

      const parsed = chatSchema.safeParse(payload);
      if (!parsed.success) return;

      const message: ChatMessage = {
        id: crypto.randomUUID(),
        senderId: socket.id,
        senderName: member.name,
        text: parsed.data.text,
        sentAt: Date.now(),
      };
      io.to(room.code).emit("chat:message", message);
    });

    socket.on("reaction:send", (payload: unknown) => {
      if (!allowReaction(socket.id)) return;
      const room = roomManager.getActiveRoom(socket.data.code as string | undefined);
      if (!room) return;
      const member = room.members.get(socket.id);
      if (!member) return;

      const parsed = reactionSchema.safeParse(payload);
      if (!parsed.success) return;

      io.to(room.code).emit("reaction:event", {
        id: crypto.randomUUID(),
        senderName: member.name,
        emoji: parsed.data.emoji,
      });
    });

    socket.on("watch:set", (payload: unknown) => {
      const room = roomManager.getHostRoom(socket.data.code as string | undefined, socket.id);
      if (!room) return;
      const parsed = watchSetSchema.safeParse(payload);
      if (!parsed.success) return;

      const { url, subtitleUrl } = parsed.data;
      room.watch = { url, subtitleUrl, playing: false, time: 0, rate: 1, updatedAt: Date.now() };
      io.to(room.code).emit("watch:update", getWatchSnapshot(room));

      const startedBy = room.members.get(socket.id)?.name ?? "Host";
      void repo.addHistory(room.code, url, startedBy);
      void repo.touchRoom(room.code);
    });

    socket.on("queue:add", (payload: unknown) => {
      const room = roomManager.getControlRoom(socket.data.code as string | undefined, socket.id);
      if (!room) return;
      const parsed = watchSetSchema.safeParse(payload);
      if (!parsed.success) return;

      const addedBy = room.members.get(socket.id)?.name ?? "Guest";
      roomManager.enqueue(room, parsed.data.url, addedBy, parsed.data.subtitleUrl);
      sendQueue(room);
    });

    socket.on("queue:remove", (payload: unknown) => {
      const room = roomManager.getControlRoom(socket.data.code as string | undefined, socket.id);
      if (!room) return;
      const parsed = queueRemoveSchema.safeParse(payload);
      if (!parsed.success) return;
      if (roomManager.removeQueueItem(room, parsed.data.id)) {
        sendQueue(room);
      }
    });

    socket.on("queue:vote", (payload: unknown) => {
      const room = roomManager.getActiveRoom(socket.data.code as string | undefined);
      if (!room || !room.members.has(socket.id)) return;
      const parsed = queueRemoveSchema.safeParse(payload);
      if (!parsed.success) return;
      if (roomManager.toggleQueueVote(room, parsed.data.id, socket.id)) {
        sendQueue(room);
      }
    });

    socket.on("queue:next", () => {
      const room = roomManager.getControlRoom(socket.data.code as string | undefined, socket.id);
      if (!room) return;
      const nextItem = roomManager.dequeueNext(room);
      if (!nextItem) return;

      room.watch = {
        url: nextItem.url,
        subtitleUrl: nextItem.subtitleUrl,
        playing: true,
        time: 0,
        rate: 1,
        updatedAt: Date.now(),
      };
      io.to(room.code).emit("watch:update", getWatchSnapshot(room));
      sendQueue(room);
      void repo.addHistory(room.code, nextItem.url, nextItem.addedBy);
    });

    socket.on("watch:control", (payload: unknown) => {
      if (!allowControl(socket.id)) return;
      const room = roomManager.getControlRoom(socket.data.code as string | undefined, socket.id);
      if (!room || !room.watch) return;
      const parsed = watchControlSchema.safeParse(payload);
      if (!parsed.success) return;

      room.watch.playing = parsed.data.playing;
      room.watch.time = parsed.data.time;
      if (parsed.data.rate !== undefined) {
        room.watch.rate = parsed.data.rate;
      }
      room.watch.updatedAt = Date.now();
      socket.to(room.code).emit("watch:update", getWatchSnapshot(room));
    });

    socket.on("watch:close", () => {
      const room = roomManager.getHostRoom(socket.data.code as string | undefined, socket.id);
      if (!room) return;
      room.watch = null;
      io.to(room.code).emit("watch:update", null);
    });

    socket.on("watch:sync", (ack?: (snapshot: unknown) => void) => {
      if (typeof ack !== "function") return;
      const room = roomManager.getActiveRoom(socket.data.code as string | undefined);
      ack(getWatchSnapshot(room ?? undefined));
    });

    socket.on("watch:history", async (ack?: (rows: unknown) => void) => {
      if (typeof ack !== "function") return;
      const code = socket.data.code as string | undefined;
      ack(code ? await repo.getHistory(code) : []);
    });

    socket.on("room:leave", () => leaveRoom(socket));
    socket.on("disconnect", () => leaveRoom(socket));
  });
}
