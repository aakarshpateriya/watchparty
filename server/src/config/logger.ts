export interface Logger {
  info: (scope: string, message: string, meta?: Record<string, unknown>) => void;
  warn: (scope: string, message: string, meta?: Record<string, unknown>) => void;
  error: (scope: string, message: string, meta?: Record<string, unknown>) => void;
}

function formatLine(
  level: "INFO" | "WARN" | "ERROR",
  scope: string,
  message: string,
  meta?: Record<string, unknown>,
  json = process.env.NODE_ENV === "production"
): string {
  const ts = new Date().toISOString();
  if (json) {
    return JSON.stringify({ ts, level, scope, message, ...meta });
  }
  const suffix = meta && Object.keys(meta).length > 0 ? ` ${JSON.stringify(meta)}` : "";
  return `${ts} [${level}] [${scope}] ${message}${suffix}`;
}

export function createLogger(silent = process.env.NODE_ENV === "test"): Logger {
  return {
    info: (scope, message, meta) => {
      if (!silent) console.info(formatLine("INFO", scope, message, meta));
    },
    warn: (scope, message, meta) => {
      if (!silent) console.warn(formatLine("WARN", scope, message, meta));
    },
    error: (scope, message, meta) => {
      if (!silent) console.error(formatLine("ERROR", scope, message, meta));
    },
  };
}
