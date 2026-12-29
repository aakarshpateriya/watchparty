import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { io as createClient, type Socket } from "socket.io-client";
import { createServerApp } from "../src/app.js";
import { createLogger } from "../src/config/logger.js";
import type { RoomRepository } from "../src/types/index.js";

function createInMemoryRepo(): RoomRepository {
  const rooms = new Set<string>();
  return {
    isReady: () => true,
    init: async () => true,
    saveRoom: async (code) => {
      rooms.add(code);
    },
    touchRoom: async () => {},
    roomExists: async (code) => rooms.has(code),
    addHistory: async () => {},
    getHistory: async () => [],
    purgeOldRooms: async () => {},
    close: async () => {},
  };
}

describe("WatchParty Server Integration", () => {
  let baseUrl = "";
  let closeApp: () => Promise<void>;

  beforeAll(async () => {
    const app = createServerApp({
      env: {
        nodeEnv: "test",
        port: 0,
        clientOrigins: ["*"],
      },
      logger: createLogger(true),
      repo: createInMemoryRepo(),
      enableRateLimit: false,
    });

    await new Promise<void>((resolve) => {
      app.httpServer.listen(0, "127.0.0.1", () => resolve());
    });

    const address = app.httpServer.address();
    if (!address || typeof address === "string") {
      throw new Error("Expected numeric port");
    }
    baseUrl = `http://127.0.0.1:${address.port}`;
    closeApp = app.close;
  });

  afterAll(async () => {
    await closeApp();
  });

  it("serves health, room creation, and room lookup", async () => {
    const health = await fetch(`${baseUrl}/health`);
    expect(health.status).toBe(200);
    expect(await health.json()).toMatchObject({ ok: true, db: true });

    const created = await fetch(`${baseUrl}/api/rooms`, { method: "POST" });
    expect(created.status).toBe(201);
    const { code } = (await created.json()) as { code: string };
    expect(code).toMatch(/^[A-Z0-9]{6}$/);

    const lookup = await fetch(`${baseUrl}/api/rooms/${code}`);
    expect(lookup.status).toBe(200);
    expect(await lookup.json()).toEqual({ exists: true, count: 0, full: false, locked: false });

    const missing = await fetch(`${baseUrl}/api/rooms/ZZZZZZ`);
    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual({ exists: false });
  });

  it("handles room join, watch sync, media state, and host transfer", async () => {
    const created = await fetch(`${baseUrl}/api/rooms`, { method: "POST" });
    const { code } = (await created.json()) as { code: string };

    const host: Socket = createClient(baseUrl, { transports: ["websocket"] });
    const guest: Socket = createClient(baseUrl, { transports: ["websocket"] });

    try {
      const hostJoin = await new Promise<{ ok: boolean; selfId: string; hostId: string }>((resolve) => {
        host.emit("room:join", { code, name: "Alice" }, resolve);
      });
      expect(hostJoin.ok).toBe(true);
      expect(hostJoin.hostId).toBe(hostJoin.selfId);

      const guestJoin = await new Promise<{ ok: boolean; selfId: string; hostId: string }>((resolve) => {
        guest.emit("room:join", { code, name: "Bob" }, resolve);
      });
      expect(guestJoin.ok).toBe(true);
      expect(guestJoin.hostId).toBe(hostJoin.selfId);

      const watchReceived = new Promise<{ url: string; playing: boolean; time: number }>((resolve) => {
        guest.once("watch:update", resolve);
      });
      host.emit("watch:set", { url: "https://example.com/movie.mp4" });
      const watchState = await watchReceived;
      expect(watchState.url).toBe("https://example.com/movie.mp4");
      expect(watchState.playing).toBe(false);

      const mediaReceived = new Promise<{ id: string; micOn: boolean; camOn: boolean }>((resolve) => {
        host.once("peer:media", resolve);
      });
      guest.emit("media:state", { micOn: false, camOn: false });
      const peerMedia = await mediaReceived;
      expect(peerMedia).toEqual({
        id: guestJoin.selfId,
        micOn: false,
        camOn: false,
        screenSharing: false,
      });

      const hostChanged = new Promise<{ hostId: string }>((resolve) => {
        guest.once("host:changed", resolve);
      });
      host.emit("room:leave");
      const nextHost = await hostChanged;
      expect(nextHost.hostId).toBe(guestJoin.selfId);
    } finally {
      host.disconnect();
      guest.disconnect();
    }
  });

  it("supports chat, reactions, queue, room lock, and kick", async () => {
    const created = await fetch(`${baseUrl}/api/rooms`, { method: "POST" });
    const { code } = (await created.json()) as { code: string };

    const host: Socket = createClient(baseUrl, { transports: ["websocket"] });
    const guest: Socket = createClient(baseUrl, { transports: ["websocket"] });
    const intruder: Socket = createClient(baseUrl, { transports: ["websocket"] });

    try {
      await new Promise((resolve) => host.emit("room:join", { code, name: "Host" }, resolve));
      const guestJoin = await new Promise<{ selfId: string }>((resolve) =>
        guest.emit("room:join", { code, name: "Guest" }, resolve)
      );

      const chatPromise = new Promise<{ senderName: string; text: string }>((resolve) =>
        guest.once("chat:message", resolve)
      );
      host.emit("chat:send", { text: "Hello world" });
      const chat = await chatPromise;
      expect(chat.senderName).toBe("Host");
      expect(chat.text).toBe("Hello world");

      const queuePromise = new Promise<{ queue: Array<{ url: string }> }>((resolve) =>
        guest.once("queue:update", resolve)
      );
      host.emit("queue:add", { url: "https://example.com/next.mp4" });
      const queueRes = await queuePromise;
      expect(queueRes.queue).toHaveLength(1);

      const lockedPromise = new Promise<{ locked: boolean }>((resolve) =>
        guest.once("room:locked", resolve)
      );
      host.emit("room:lock", { locked: true });
      expect((await lockedPromise).locked).toBe(true);

      const intruderRes = await new Promise<{ ok: boolean; error: string }>((resolve) =>
        intruder.emit("room:join", { code, name: "Intruder" }, resolve)
      );
      expect(intruderRes.ok).toBe(false);

      const kickedPromise = new Promise<{ reason: string }>((resolve) =>
        guest.once("room:kicked", resolve)
      );
      host.emit("room:kick", { id: guestJoin.selfId });
      expect((await kickedPromise).reason).toContain("removed");
    } finally {
      host.disconnect();
      guest.disconnect();
      intruder.disconnect();
    }
  });
});
