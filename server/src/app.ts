import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import express, { type NextFunction, type Request, type Response } from "express";
import cors from "cors";
import helmet from "helmet";
import { Server } from "socket.io";
import type { ServerEnv } from "./config/env.js";
import type { Logger } from "./config/logger.js";
import type { RoomRepository } from "./types/index.js";
import { createIceService, type IceServerConfig } from "./services/iceService.js";
import { createRoomManager } from "./services/roomManager.js";
import { createApiRouter } from "./routes/api.js";
import { registerSocketHandlers } from "./socket/registerHandlers.js";

export interface AppDependencies {
  env: ServerEnv;
  logger: Logger;
  repo: RoomRepository;
  iceService?: { getIceServers: () => Promise<IceServerConfig[]> };
  enableRateLimit?: boolean;
}

export function createServerApp(deps: AppDependencies) {
  const { env, logger, repo, enableRateLimit = env.nodeEnv !== "test" } = deps;
  const iceService =
    deps.iceService ??
    createIceService(env.turnCredentialsUrl, logger, {
      urls: env.turnUrls,
      username: env.turnUsername,
      credential: env.turnCredential,
    });
  const roomManager = createRoomManager(repo);

  const app = express();
  app.set("trust proxy", 1);
  app.use(
    helmet({
      crossOriginEmbedderPolicy: false,
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'", "https://www.youtube.com", "https://s.ytimg.com"],
          frameSrc: ["'self'", "https://www.youtube.com", "https://www.youtube-nocookie.com"],
          mediaSrc: ["'self'", "https:", "blob:"],
          imgSrc: ["'self'", "data:", "https:"],
          connectSrc: ["'self'", "https:", "wss:", "ws:"],
        },
      },
    })
  );
  app.use(cors({ origin: env.clientOrigins }));
  app.use(express.json({ limit: "32kb" }));

  app.use(createApiRouter({ repo, roomManager, iceService, enableRateLimit }));

  if (env.staticDir && fs.existsSync(env.staticDir)) {
    const resolvedStatic = path.resolve(env.staticDir);
    app.use(express.static(resolvedStatic));
    app.get("*", (_req, res, next) => {
      const indexFile = path.join(resolvedStatic, "index.html");
      if (fs.existsSync(indexFile)) res.sendFile(indexFile);
      else next();
    });
  }

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const message = err instanceof Error ? err.message : "Internal server error";
    logger.error("http", "Unhandled route error", { error: message });
    res.status(500).json({ error: "Internal server error" });
  });

  const httpServer = http.createServer(app);
  const io = new Server(httpServer, {
    cors: { origin: env.clientOrigins },
  });

  registerSocketHandlers(io, roomManager, repo);

  const intervals: NodeJS.Timeout[] = [];

  function startCleanupIntervals(): void {
    const pruneTimer = setInterval(() => {
      roomManager.pruneEmptyRooms();
    }, 30 * 1000);
    pruneTimer.unref();

    const purgeTimer = setInterval(() => {
      void repo.purgeOldRooms();
    }, 60 * 60 * 1000);
    purgeTimer.unref();

    intervals.push(pruneTimer, purgeTimer);
  }

  async function close(): Promise<void> {
    intervals.forEach((timer) => clearInterval(timer));
    intervals.length = 0;

    await new Promise<void>((resolve) => {
      void io.close(() => resolve());
    });

    if (httpServer.listening) {
      await new Promise<void>((resolve, reject) => {
        httpServer.close((err) => (err ? reject(err) : resolve()));
      });
    }

    await repo.close();
  }

  return {
    app,
    httpServer,
    io,
    roomManager,
    startCleanupIntervals,
    close,
  };
}
