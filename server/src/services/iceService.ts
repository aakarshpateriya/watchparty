import type { Logger } from "../config/logger.js";

export interface IceServerConfig {
  urls: string | string[];
  username?: string;
  credential?: string;
}

const DEFAULT_STUN: IceServerConfig[] = [
  { urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] },
];

const CACHE_TTL_MS = 10 * 60 * 1000;
const ERROR_BACKOFF_MS = 9 * 60 * 1000;

export function createIceService(turnCredentialsUrl: string | undefined, logger: Logger) {
  let cache: { at: number; servers: IceServerConfig[] } = {
    at: 0,
    servers: DEFAULT_STUN,
  };

  return {
    async getIceServers(): Promise<IceServerConfig[]> {
      if (!turnCredentialsUrl) {
        return DEFAULT_STUN;
      }

      if (Date.now() - cache.at < CACHE_TTL_MS) {
        return cache.servers;
      }

      try {
        const response = await fetch(turnCredentialsUrl, { signal: AbortSignal.timeout(5000) });
        if (!response.ok) {
          throw new Error(`TURN API answered with status ${response.status}`);
        }
        const turn: unknown = await response.json();
        const extra = Array.isArray(turn) ? (turn as IceServerConfig[]) : [];
        cache = {
          at: Date.now(),
          servers: [...DEFAULT_STUN, ...extra],
        };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        logger.error("ice", "Failed to fetch TURN credentials", { error: message });
        cache = {
          at: Date.now() - ERROR_BACKOFF_MS,
          servers: DEFAULT_STUN,
        };
      }

      return cache.servers;
    },
  };
}
