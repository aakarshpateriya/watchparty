import { describe, expect, it } from "vitest";
import {
  createRoomManager,
  getWatchSnapshot,
  normalizeRoomCode,
} from "../src/services/roomManager.js";
import type { RoomRepository } from "../src/types/index.js";

function createMockRepo(): RoomRepository {
  const saved = new Set<string>();
  return {
    isReady: () => false,
    init: async () => false,
    saveRoom: async (code) => {
      saved.add(code);
    },
    touchRoom: async () => {},
    roomExists: async (code) => saved.has(code),
    addHistory: async () => {},
    getHistory: async () => [],
    purgeOldRooms: async () => {},
    close: async () => {},
  };
}

describe("normalizeRoomCode", () => {
  it("normalizes lowercase and strips invalid characters", () => {
    expect(normalizeRoomCode("ab-c 123!xyz")).toBe("ABC123");
    expect(normalizeRoomCode(null)).toBe("");
  });
});

describe("getWatchSnapshot", () => {
  it("advances time only when playing", () => {
    const now = 10_000;
    const playingRoom = {
      code: "ABC234",
      hostId: "s1",
      locked: false,
      members: new Map(),
      emptySince: null,
      queue: [],
      controllers: new Set<string>(),
      watch: { url: "https://example.com/v.mp4", playing: true, time: 12, rate: 1, updatedAt: 7_000 },
    };
    expect(getWatchSnapshot(playingRoom, now)).toEqual({
      url: "https://example.com/v.mp4",
      playing: true,
      time: 15,
      rate: 1,
      subtitleUrl: undefined,
    });

    const pausedRoom = {
      ...playingRoom,
      watch: { url: "https://example.com/v.mp4", playing: false, time: 12, rate: 1, updatedAt: 7_000 },
    };
    expect(getWatchSnapshot(pausedRoom, now)).toEqual({
      url: "https://example.com/v.mp4",
      playing: false,
      time: 12,
      rate: 1,
      subtitleUrl: undefined,
    });
  });
});

describe("createRoomManager", () => {
  it("elects a controller as next host when the host leaves", async () => {
    const manager = createRoomManager(createMockRepo());
    const room = await manager.createRoom();

    manager.addMember(room, "s1", "Alice");
    manager.addMember(room, "s2", "Bob");
    manager.addMember(room, "s3", "Charlie");
    room.controllers.add("s3");

    const res = manager.removeMember(room.code, "s1");
    expect(res?.hostChanged).toBe(true);
    expect(room.hostId).toBe("s3");
    expect(room.controllers.has("s3")).toBe(false);
  });

  it("resets watch state when the last member leaves and prunes expired rooms", async () => {
    const manager = createRoomManager(createMockRepo());
    const room = await manager.createRoom();
    manager.addMember(room, "s1", "Alice");
    room.watch = {
      url: "https://example.com/v.mp4",
      playing: true,
      time: 10,
      rate: 1,
      updatedAt: Date.now(),
    };

    manager.removeMember(room.code, "s1");
    expect(room.hostId).toBeNull();
    expect(room.watch).toBeNull();
    expect(room.emptySince).not.toBeNull();

    const deleted = manager.pruneEmptyRooms((room.emptySince ?? 0) + 3 * 60 * 1000);
    expect(deleted).toBe(1);
    expect(manager.size()).toBe(0);
  });
});
