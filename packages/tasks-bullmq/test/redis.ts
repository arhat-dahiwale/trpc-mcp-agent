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

/** Delete every key matching `pattern`, with SCAN (never KEYS, which blocks Redis). */
export async function deleteMatching(redis: IORedis, pattern: string): Promise<number> {
  let deleted = 0;
  for await (const keys of redis.scanStream({ match: pattern, count: 500 })) {
    const batch = keys as string[];
    if (batch.length > 0) deleted += await redis.unlink(...batch);
  }
  return deleted;
}
