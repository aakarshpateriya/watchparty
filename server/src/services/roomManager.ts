import crypto from "node:crypto";
import type { PeerSummary, QueueItem, Room, RoomRepository, WatchSnapshot } from "../types/index.js";

export const MAX_USERS = 5;
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const EMPTY_ROOM_TTL_MS = 2 * 60 * 1000;

export function normalizeRoomCode(raw: unknown): string {
  return String(raw ?? "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 6);
}

export function getWatchSnapshot(room: Room | undefined, now = Date.now()): WatchSnapshot | null {
  const w = room?.watch;
  if (!w) return null;
  const elapsed = w.playing ? ((now - w.updatedAt) / 1000) * w.rate : 0;
  return {
    url: w.url,
    playing: w.playing,
    time: Math.max(0, w.time + elapsed),
    rate: w.rate,
    subtitleUrl: w.subtitleUrl,
  };
}

export function createRoomManager(repo: RoomRepository) {
  const rooms = new Map<string, Room>();

  const buildRoom = (code: string): Room => ({
    code,
    hostId: null,
    locked: false,
    members: new Map(),
    emptySince: Date.now(),
    watch: null,
    queue: [],
    controllers: new Set(),
  });

  function generateCode(): string {
    let code: string;
    do {
      code = Array.from(crypto.randomBytes(6), (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join("");
    } while (rooms.has(code));
    return code;
  }

  return {
    MAX_USERS,

    async createRoom(): Promise<Room> {
      const code = generateCode();
      const room = buildRoom(code);
      rooms.set(code, room);
      await repo.saveRoom(code);
      return room;
    },

    async getRoom(rawCode: string): Promise<Room | null> {
      const code = normalizeRoomCode(rawCode);
      if (code.length !== 6) return null;
      let room = rooms.get(code);
      if (room) return room;
      if (!(await repo.roomExists(code))) return null;
      room = rooms.get(code);
      if (!room) {
        room = buildRoom(code);
        rooms.set(code, room);
      }
      return room;
    },

    getActiveRoom(code: string | undefined): Room | null {
      if (!code) return null;
      return rooms.get(code) ?? null;
    },

    getHostRoom(code: string | undefined, socketId: string): Room | null {
      const room = this.getActiveRoom(code);
      return room && room.hostId === socketId ? room : null;
    },

    getControlRoom(code: string | undefined, socketId: string): Room | null {
      const room = this.getActiveRoom(code);
      if (!room) return null;
      return room.hostId === socketId || room.controllers.has(socketId) ? room : null;
    },

    listPeers(room: Room): PeerSummary[] {
      return [...room.members.entries()].map(([id, m]) => ({
        id,
        name: m.name,
        micOn: m.micOn,
        camOn: m.camOn,
        screenSharing: m.screenSharing,
      }));
    },

    addMember(
      room: Room,
      socketId: string,
      name: string,
      micOn = true,
      camOn = true,
      screenSharing = false
    ): void {
      room.members.set(socketId, {
        id: socketId,
        name,
        joinedAt: Date.now(),
        micOn,
        camOn,
        screenSharing,
      });
      room.emptySince = null;
      if (!room.hostId) {
        room.hostId = socketId;
      }
    },

    removeMember(
      code: string,
      socketId: string
    ): { room: Room; hostChanged: boolean; permsChanged: boolean } | null {
      const room = rooms.get(code);
      if (!room) return null;

      room.members.delete(socketId);
      const hadPerm = room.controllers.delete(socketId);

      if (room.members.size === 0) {
        room.hostId = null;
        room.locked = false;
        room.watch = null;
        room.queue = [];
        room.controllers.clear();
        room.emptySince = Date.now();
        return { room, hostChanged: false, permsChanged: false };
      }

      let hostChanged = false;
      let permsChanged = hadPerm;
      if (room.hostId === socketId) {
        const ids = [...room.members.keys()];
        room.hostId = ids.find((id) => room.controllers.has(id)) ?? ids[0];
        room.controllers.delete(room.hostId);
        hostChanged = true;
        permsChanged = true;
      }

      return { room, hostChanged, permsChanged };
    },

    transferHost(room: Room, targetId: string): boolean {
      if (!room.members.has(targetId) || room.hostId === targetId) return false;
      room.hostId = targetId;
      room.controllers.delete(targetId);
      return true;
    },

    enqueue(room: Room, url: string, addedBy: string, subtitleUrl?: string): QueueItem {
      const item: QueueItem = {
        id: crypto.randomUUID(),
        url,
        subtitleUrl,
        addedBy,
        votes: [],
      };
      room.queue.push(item);
      return item;
    },

    toggleQueueVote(room: Room, itemId: string, socketId: string): boolean {
      const item = room.queue.find((q) => q.id === itemId);
      if (!item) return false;
      const idx = item.votes.indexOf(socketId);
      if (idx === -1) item.votes.push(socketId);
      else item.votes.splice(idx, 1);
      room.queue.sort((a, b) => b.votes.length - a.votes.length);
      return true;
    },

    dequeueNext(room: Room): QueueItem | null {
      return room.queue.shift() ?? null;
    },

    removeQueueItem(room: Room, itemId: string): boolean {
      const idx = room.queue.findIndex((item) => item.id === itemId);
      if (idx === -1) return false;
      room.queue.splice(idx, 1);
      return true;
    },

    pruneEmptyRooms(now = Date.now()): number {
      let deleted = 0;
      for (const [code, room] of rooms) {
        if (room.members.size === 0 && room.emptySince !== null && now - room.emptySince > EMPTY_ROOM_TTL_MS) {
          rooms.delete(code);
          deleted += 1;
        }
      }
      return deleted;
    },

    size(): number {
      return rooms.size;
    },
  };
}

export type RoomManager = ReturnType<typeof createRoomManager>;
