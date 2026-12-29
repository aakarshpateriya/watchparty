import { Router } from "express";
import rateLimit from "express-rate-limit";
import type { RoomRepository } from "../types/index.js";
import type { RoomManager } from "../services/roomManager.js";

export interface IceProvider {
  getIceServers: () => Promise<unknown[]>;
}

export function createApiRouter(deps: {
  repo: RoomRepository;
  roomManager: RoomManager;
  iceService: IceProvider;
  enableRateLimit?: boolean;
}): Router {
  const router = Router();
  const { repo, roomManager, iceService, enableRateLimit = true } = deps;

  const apiLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 60,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    skip: () => !enableRateLimit,
    message: { error: "Too many requests. Please try again in a minute." },
  });

  router.get("/health", (_req, res) => {
    res.json({
      ok: true,
      db: repo.isReady(),
      uptimeSec: Math.floor(process.uptime()),
      activeRooms: roomManager.size(),
    });
  });

  router.get("/api/ice", apiLimiter, async (_req, res) => {
    const iceServers = await iceService.getIceServers();
    res.json({ iceServers });
  });

  router.post("/api/rooms", apiLimiter, async (_req, res, next) => {
    try {
      const room = await roomManager.createRoom();
      res.status(201).json({ code: room.code });
    } catch (err) {
      next(err);
    }
  });

  router.get("/api/rooms/:code", apiLimiter, async (req, res, next) => {
    try {
      const code = Array.isArray(req.params.code) ? req.params.code[0] : req.params.code;
      const room = await roomManager.getRoom(code);
      if (!room) {
        res.status(404).json({ exists: false });
        return;
      }
      res.json({
        exists: true,
        count: room.members.size,
        full: room.members.size >= roomManager.MAX_USERS,
        locked: room.locked,
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
