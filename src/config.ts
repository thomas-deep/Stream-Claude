/** Env-based configuration. Pure functions take an env record for testability. */

type Env = Record<string, string | undefined>;

export const DEFAULT_PORT = 9210;
export const DEFAULT_SESSION_TTL_MIN = 60;
export const PERMISSION_TIMEOUT_MS = 120_000;

export function parseIntEnv(value: string | undefined, fallback: number): number {
  const n = Number.parseInt(value ?? "", 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

export function portFromEnv(env: Env = process.env): number {
  return parseIntEnv(env.STREAMCLAUDE_PORT, DEFAULT_PORT);
}

export function sessionTtlMsFromEnv(env: Env = process.env): number {
  return parseIntEnv(env.STREAMCLAUDE_SESSION_TTL_MIN, DEFAULT_SESSION_TTL_MIN) * 60_000;
}

export function debugFromEnv(env: Env = process.env): boolean {
  return env.STREAMCLAUDE_DEBUG === "1";
}
