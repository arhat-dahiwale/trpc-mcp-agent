/**
 * Configuration from the environment. Defaults are for local development
 * only (docker containers from the README / docker compose) and are refused
 * in production for anything secret.
 */

const production = process.env.NODE_ENV === "production";

function value(name: string, devDefault: string, secret = false): string {
  const raw = process.env[name];
  if (raw !== undefined && raw !== "") return raw;
  if (production && secret) throw new Error(`${name} must be set in production.`);
  return devDefault;
}

export const env = {
  port: Number(process.env.PORT ?? 3001),
  databaseUrl: value(
    "DATABASE_URL",
    "postgres://trpcmcp:trpcmcp-local-dev@127.0.0.1:5439/trpcmcp",
    true,
  ),
  redisUrl: value("REDIS_URL", "redis://127.0.0.1:6399"),
  authSecret: value("BETTER_AUTH_SECRET", "dev-only-insecure-secret-change-me-0123456789", true),
  /** Public origin of the playground (Better Auth trusted origin, cookies). */
  publicUrl: value("PUBLIC_URL", "http://localhost:3000"),
  /** Prefix for Redis keys and the BullMQ queue (tests isolate themselves with it). */
  tasksPrefix: value("TASKS_PREFIX", "demo:"),
};
