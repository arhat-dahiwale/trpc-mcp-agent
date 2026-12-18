import IORedis from "ioredis";

export const REDIS_URL = process.env.REDIS_URL ?? "redis://127.0.0.1:6399";

/** Fails fast so tests are reported as skipped without Redis. */
export async function redisAvailable(): Promise<boolean> {
  const probe = new IORedis(REDIS_URL, {
    lazyConnect: true,
    connectTimeout: 500,
    maxRetriesPerRequest: 1,
    retryStrategy: () => null,
  });
  probe.on("error", () => undefined);
  try {
    await probe.connect();
    return probe.status === "ready";
  } catch {
    return false;
  } finally {
    probe.disconnect();
  }
}

export function connect(): IORedis {
  return new IORedis(REDIS_URL, { maxRetriesPerRequest: null });
}
