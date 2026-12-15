import pg from "pg";

const { Pool } = pg;
const url = process.env.DATABASE_URL;
const pool = url ? new Pool({ connectionString: url, max: 5 }) : null;
pool?.on("error", (e) => console.error("[db] idle client error:", e.message));

let ready = false;
export const isDbReady = () => ready;

export async function initDb() {
  if (!pool) {
    console.log("[db] DATABASE_URL not set -> running without persistence");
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
    console.log("[db] connected, tables ready");
  } catch (e) {
    console.error("[db] init failed, continuing without persistence:", e.message);
  }
  return ready;
}

// Every query goes through here: a DB problem never crashes realtime features
async function q(text, params = [], fallback = []) {
  if (!ready) return fallback;
  try {
    return (await pool.query(text, params)).rows;
  } catch (e) {
    console.error("[db]", e.message);
    return fallback;
  }
}

export const saveRoom = (code) => q("INSERT INTO rooms (code) VALUES ($1) ON CONFLICT DO NOTHING", [code]);
export const touchRoom = (code) => q("UPDATE rooms SET last_active_at = now() WHERE code = $1", [code]);

export async function roomExistsInDb(code) {
  const rows = await q("SELECT 1 FROM rooms WHERE code = $1", [code]);
  return rows.length > 0;
}

export const addHistory = (code, url, by) =>
  q("INSERT INTO watch_history (room_code, url, started_by) VALUES ($1, $2, $3)", [code, url, by]);

// Latest 10 distinct links for a room, newest first
export const getHistory = (code, limit = 10) =>
  q(
    `SELECT url, started_by, started_at FROM (
       SELECT DISTINCT ON (url) url, started_by, started_at
       FROM watch_history WHERE room_code = $1
       ORDER BY url, started_at DESC
     ) t ORDER BY started_at DESC LIMIT $2`,
    [code, limit]
  );

// Housekeeping: forget rooms nobody used for 30 days
export const purgeOldRooms = () =>
  q("DELETE FROM rooms WHERE last_active_at < now() - interval '30 days'");