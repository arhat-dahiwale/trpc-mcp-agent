import { expect, test, type APIRequestContext } from "@playwright/test";

/**
 * S16 (reports/run-3/OVERNIGHT.md). Until run 4 the playground passed the
 * client's X-Forwarded-For to the backend unchanged, and the backend's sign-in
 * rate limit (30 per minute per address, examples/backend/src/auth.ts) keyed
 * on it: a client that sent a new value with every request was never limited.
 * The playground server now sets the header from the connection.
 *
 * Better Auth enables rate limiting only in production, which is what
 * `docker compose up` runs. Against `pnpm dev` the limit is off and this test
 * skips itself.
 */
const SIGN_IN = "/api/auth/sign-in/email";
// One more than the limit: if all attempts share one limit, one must get 429.
const ATTEMPTS = 31;

interface Attempts {
  statuses: number[];
  /** Seconds until the limit lifts, from the 429 (`X-Retry-After`); undefined without a 429. */
  retryAfter: number | undefined;
}

async function wrongPasswordSignIns(
  request: APIRequestContext,
  origin: string,
  forwardedFor: (attempt: number) => string | undefined,
): Promise<Attempts> {
  const statuses: number[] = [];
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    const spoofed = forwardedFor(attempt);
    const res = await request.post(SIGN_IN, {
      headers: spoofed === undefined ? { origin } : { origin, "x-forwarded-for": spoofed },
      data: { email: "rate-limit-probe@demo.test", password: "not-the-password" },
    });
    statuses.push(res.status());
    if (res.status() === 429) {
      return { statuses, retryAfter: Number(res.headers()["x-retry-after"]) };
    }
  }
  return { statuses, retryAfter: undefined };
}

test("a spoofed X-Forwarded-For does not bypass the sign-in rate limit", async ({
  request,
  baseURL,
}) => {
  test.setTimeout(180_000);
  const origin = new URL(baseURL ?? "http://localhost:3000").origin;

  // A new address with every attempt, as in the run-3 probe.
  const spoofed = await wrongPasswordSignIns(request, origin, (n) => `198.51.100.${n}`);
  if (spoofed.retryAfter === undefined) {
    // No 429: either the spoofed header bypassed the limit, or the limit is off.
    const plain = await wrongPasswordSignIns(request, origin, () => undefined);
    expect(
      plain.retryAfter,
      "the limit holds without the header, so the spoofed header bypassed it",
    ).toBeUndefined();
    test.skip(true, "rate limiting is off (development mode); run against docker compose");
    return;
  }
  // Every attempt before the 429 reached the sign-in endpoint and was refused normally.
  expect(spoofed.statuses.slice(0, -1).every((status) => status === 401)).toBe(true);
  const retryAfter = spoofed.retryAfter;
  expect(retryAfter).toBeGreaterThan(0);

  // Leave the stack usable for the next run: wait out the window, then check the limit lifted.
  await new Promise((resolve) => setTimeout(resolve, (retryAfter + 1) * 1000));
  const after = await request.post(SIGN_IN, {
    headers: { origin },
    data: { email: "rate-limit-probe@demo.test", password: "not-the-password" },
  });
  expect(after.status()).toBe(401);
});
