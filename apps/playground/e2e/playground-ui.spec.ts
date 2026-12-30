import { expect, test, type Page } from "@playwright/test";

/**
 * Run 8 (UI redesign): the MCP tab's copy buttons put the real values on the
 * clipboard while the page masks the token; tool chips never spill out of
 * their cards; on a phone the tool form is a drawer above the sticky header.
 */

async function signInAs(page: Page, role: "owner" | "viewer") {
  await page.goto("/");
  await expect(page.getByTestId("sign-in").or(page.getByTestId("whoami"))).toBeVisible();
  if (await page.getByTestId("whoami").isVisible()) {
    await page.getByTestId("sign-out").click();
    await expect(page.getByTestId("sign-in")).toBeVisible();
  }
  await page.getByTestId(`sign-in-${role}`).click();
  await expect(page.getByTestId("role")).toHaveText(role);
}

test("MCP copy buttons copy the endpoint, the header and both snippets", async ({
  page,
  context,
  baseURL,
}) => {
  const origin = new URL(baseURL ?? "http://localhost:3000").origin;
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin });
  await signInAs(page, "owner");
  await page.getByTestId("tab-mcp").click();
  const info = page.getByTestId("mcp-info");
  await expect(info).toBeVisible();
  // On screen the token is masked until "Show token".
  await expect(info.locator("pre").first()).toContainText("•");

  const copy = async (testId: string): Promise<string> => {
    await page.getByTestId(testId).click();
    await expect(page.getByTestId(testId)).toHaveAttribute("data-copy-state", "copied");
    // The Windows clipboard turns \n into \r\n on read.
    return (await page.evaluate(() => navigator.clipboard.readText())).replace(/\r\n/g, "\n");
  };

  const url = `${origin}/mcp`;
  expect(await copy("copy-endpoint")).toBe(url);
  const header = await copy("copy-header");
  expect(header).toMatch(/^Authorization: Bearer [^\s•]+$/);
  const bearer = header.slice("Authorization: ".length);
  expect(await copy("copy-claude-code")).toBe(
    `claude mcp add --transport http trpc-mcp-playground ${url} --header "Authorization: ${bearer}"`,
  );
  expect(JSON.parse(await copy("copy-config"))).toEqual({
    mcpServers: { "trpc-mcp-playground": { url, headers: { Authorization: bearer } } },
  });
});

for (const viewport of [
  { width: 390, height: 844 },
  { width: 1440, height: 900 },
]) {
  test(`tool chips stay inside their cards at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await signInAs(page, "owner");
    const cards = page.getByTestId("tool-list").locator("button[data-tool]");
    await expect(cards).toHaveCount(6);
    // The card the brief named: three chips, before the redesign the last one overflowed.
    await expect(page.getByTestId("tool-reports_generate").locator(".ui-chip")).toHaveText([
      "mutation",
      "task",
      "destructive",
    ]);
    const spilled = await cards.evaluateAll((elements) =>
      elements.flatMap((card) => {
        const box = card.getBoundingClientRect();
        return [...card.querySelectorAll(".ui-chip")]
          .filter((chip) => {
            const c = chip.getBoundingClientRect();
            return (
              c.left < box.left - 0.5 || c.right > box.right + 0.5 || c.bottom > box.bottom + 0.5
            );
          })
          .map((chip) => `${card.getAttribute("data-tool")}: ${chip.textContent}`);
      }),
    );
    expect(spilled).toEqual([]);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
  });
}

test("on a phone the tool form is a drawer above the header, and Escape closes it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signInAs(page, "viewer");
  await page.getByTestId("tool-notes_search").click();
  const drawer = page.getByRole("dialog", { name: "notes_search details" });
  await expect(drawer).toBeVisible();
  // The point under the sticky header belongs to the drawer, not to the header.
  const onTop = await page.evaluate(() => {
    const dialog = document.querySelector("[role=dialog]");
    const hit = document.elementFromPoint(window.innerWidth - 40, 30);
    return dialog !== null && hit !== null && dialog.contains(hit);
  });
  expect(onTop).toBe(true);
  await page.keyboard.press("Escape");
  await expect(drawer).toBeHidden();
  await expect(page.getByTestId("tool-notes_search")).toBeFocused();
});
