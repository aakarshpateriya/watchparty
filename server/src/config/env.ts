import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  CLIENT_ORIGIN: z.string().default("http://localhost:5173"),
  DATABASE_URL: z.string().optional(),
  TURN_CREDENTIALS_URL: z.string().url().optional().or(z.literal("")),
  TURN_URLS: z.string().optional(),
  TURN_USERNAME: z.string().optional(),
  TURN_CREDENTIAL: z.string().optional(),
  STATIC_DIR: z.string().optional(),
});

export interface ServerEnv {
  nodeEnv: "development" | "production" | "test";
  port: number;
  clientOrigins: string[];
  databaseUrl?: string;
  turnCredentialsUrl?: string;
  turnUrls?: string[];
  turnUsername?: string;
  turnCredential?: string;
  staticDir?: string;
}

export function loadEnv(raw: NodeJS.ProcessEnv = process.env): ServerEnv {
  const parsed = envSchema.parse(raw);
  const clientOrigins = parsed.CLIENT_ORIGIN.split(",")
    .map((origin) => origin.trim().replace(/\/+$/, ""))
    .filter(Boolean);
  const turnUrls = (parsed.TURN_URLS ?? "")
    .split(",")
    .map((u) => u.trim())
    .filter(Boolean);

  return {
    nodeEnv: parsed.NODE_ENV,
    port: parsed.PORT,
    clientOrigins: clientOrigins.length > 0 ? clientOrigins : ["http://localhost:5173"],
    databaseUrl: parsed.DATABASE_URL || undefined,
    turnCredentialsUrl: parsed.TURN_CREDENTIALS_URL || undefined,
    turnUrls: turnUrls.length > 0 ? turnUrls : undefined,
    turnUsername: parsed.TURN_USERNAME || undefined,
    turnCredential: parsed.TURN_CREDENTIAL || undefined,
    staticDir: parsed.STATIC_DIR || undefined,
  };
}
