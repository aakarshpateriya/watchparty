import "dotenv/config";
import { loadEnv } from "./config/env.js";
import { createLogger } from "./config/logger.js";
import { createDatabase } from "./db/database.js";
import { createServerApp } from "./app.js";

async function main(): Promise<void> {
  const env = loadEnv();
  const logger = createLogger();
  const repo = createDatabase(env.databaseUrl, logger);

  await repo.init();

  const serverApp = createServerApp({ env, logger, repo });
  serverApp.startCleanupIntervals();

  serverApp.httpServer.listen(env.port, () => {
    logger.info("server", `WatchParty server listening on http://localhost:${env.port}`);
  });

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info("server", `Received ${signal}, shutting down gracefully`);
    try {
      await serverApp.close();
      process.exit(0);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      logger.error("server", "Error during shutdown", { error: message });
      process.exit(1);
    }
  };

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

main().catch((err) => {
  console.error("Fatal startup error:", err);
  process.exit(1);
});
