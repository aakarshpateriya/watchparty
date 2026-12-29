import pg from "pg";
import type { Logger } from "../config/logger.js";
import type { RoomRepository, WatchHistoryRow } from "../types/index.js";

const { Pool } = pg;

export function createDatabase(databaseUrl: string | undefined, logger: Logger): RoomRepository {
  const isLocalDb =
    !databaseUrl ||
    databaseUrl.includes("localhost") ||
    databaseUrl.includes("127.0.0.1") ||
    databaseUrl.includes("@db:");

  const pool = databaseUrl
    ? new Pool({
        connectionString: databaseUrl,
        max: 10,
        ssl: isLocalDb ? undefined : { rejectUnauthorized: false },
      })
    : null;
  pool?.on("error", (err) => {
    logger.error("db", "Idle PostgreSQL client error", { error: err.message });
  });

  let ready = false;

  async function query<T extends pg.QueryResultRow>(
    text: string,
    params: unknown[] = [],
    fallback: T[] = []
  ): Promise<T[]> {
    if (!ready || !pool) return fallback;
    try {
      const result = await pool.query<T>(text, params);
      return result.rows;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      logger.error("db", "Query failed", { error: message });
      return fallback;
    }
  }

  return {
    isReady: () => ready,

    async init(): Promise<boolean> {
      if (!pool) {
        logger.info("db", "DATABASE_URL not set; running without persistence");
        return false;
      }
      try {
        await pool.query(`
          CREATE TABLE IF NOT EXISTS rooms (
            code            VARCHAR(6)  PRIMARY KEY,
            created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
            last_active_at  TIMESTAMPTZ NOT NULL DEFAULT now()
          )`);
        await pool.query(`
          CREATE TABLE IF NOT EXISTS watch_history (
            id          BIGSERIAL   PRIMARY KEY,
            room_code   VARCHAR(6)  NOT NULL REFERENCES rooms(code) ON DELETE CASCADE,
            url         TEXT        NOT NULL,
            started_by  TEXT        NOT NULL,
            started_at  TIMESTAMPTZ NOT NULL DEFAULT now()
          )`);
        await pool.query(
          `CREATE INDEX IF NOT EXISTS watch_history_room_idx ON watch_history (room_code, started_at DESC)`
        );
        ready = true;
        logger.info("db", "Connected and schema verified");
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        logger.error("db", "Initialization failed; continuing without persistence", { error: message });
      }
      return ready;
    },

    async saveRoom(code: string): Promise<void> {
      await query("INSERT INTO rooms (code) VALUES ($1) ON CONFLICT DO NOTHING", [code]);
    },

    async touchRoom(code: string): Promise<void> {
      await query("UPDATE rooms SET last_active_at = now() WHERE code = $1", [code]);
    },

    async roomExists(code: string): Promise<boolean> {
      const rows = await query<{ exists: number }>("SELECT 1 AS exists FROM rooms WHERE code = $1", [code]);
      return rows.length > 0;
    },

    async addHistory(code: string, url: string, startedBy: string): Promise<void> {
      await query("INSERT INTO watch_history (room_code, url, started_by) VALUES ($1, $2, $3)", [
        code,
        url,
        startedBy,
      ]);
    },

    async getHistory(code: string, limit = 10): Promise<WatchHistoryRow[]> {
      return query<WatchHistoryRow>(
        `SELECT url, started_by, started_at FROM (
           SELECT DISTINCT ON (url) url, started_by, started_at
           FROM watch_history WHERE room_code = $1
           ORDER BY url, started_at DESC
         ) t ORDER BY started_at DESC LIMIT $2`,
        [code, limit]
      );
    },

    async purgeOldRooms(): Promise<void> {
      await query("DELETE FROM rooms WHERE last_active_at < now() - interval '30 days'");
    },

    async close(): Promise<void> {
      ready = false;
      if (pool) {
        await pool.end();
      }
    },
  };
}
