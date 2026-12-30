import { chromium, type FullConfig } from "@playwright/test";

const WARM_UP_MS = 120_000;

/**
 * Warm-up before the suite. Right after `docker compose up --build`, the first
 * page load can lose static-asset connections: in run 3, on Docker Desktop for
 * Windows, the HTML came back in 41 ms but three chunk requests hung for 30 s
 * and were reset, so the first test never saw the page. Load the page until it
 * renders the sign-in state; a stack that never gets there fails here with a
 * clear message. The tests themselves keep `retries: 0`.
 */
export default async function globalSetup(config: FullConfig): Promise<void> {
  const baseURL = config.projects[0]?.use.baseURL ?? "http://localhost:3000";
  const browser = await chromium.launch();
  const deadline = Date.now() + WARM_UP_MS;
  let lastError: unknown;
  try {
    while (Date.now() < deadline) {
      const page = await browser.newPage();
      try {
        await page.goto(baseURL, { waitUntil: "load", timeout: 30_000 });
        await page
          .getByTestId("sign-in")
          .or(page.getByTestId("whoami"))
          .first()
          .waitFor({ state: "visible", timeout: 30_000 });
        return;
      } catch (error) {
        lastError = error;
      } finally {
        await page.close();
      }
    }
  } finally {
    await browser.close();
  }
  throw new Error(
    `The playground at ${baseURL} did not render within ${WARM_UP_MS / 1000} s: ${String(lastError)}`,
  );
}
