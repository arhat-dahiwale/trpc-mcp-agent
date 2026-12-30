import { expect, test, type Page } from "@playwright/test";

async function signInAs(page: Page, role: "owner" | "admin" | "member" | "viewer") {
  await page.goto("/");
  // Wait until the page knows whether someone is signed in.
  await expect(page.getByTestId("sign-in").or(page.getByTestId("whoami"))).toBeVisible();
  if (await page.getByTestId("whoami").isVisible()) {
    await page.getByTestId("sign-out").click();
    await expect(page.getByTestId("sign-in")).toBeVisible();
  }
  await page.getByTestId(`sign-in-${role}`).click();
  await expect(page.getByTestId("role")).toHaveText(role);
}

async function toolNames(page: Page): Promise<string[]> {
  await expect(page.getByTestId("tool-list").locator("button").first()).toBeVisible();
  const buttons = page.getByTestId("tool-list").locator("button[data-tool]");
  const names = await buttons.evaluateAll((els) =>
    els.map((e) => e.getAttribute("data-tool") ?? ""),
  );
  return names.sort();
}

test("role-based tool visibility follows the DATA.md matrix", async ({ page }) => {
  await signInAs(page, "viewer");
  await expect.poll(() => toolNames(page)).toEqual(["notes_search", "tasks_list"]);
  await signInAs(page, "member");
  await expect
    .poll(() => toolNames(page))
    .toEqual(["notes_create", "notes_search", "tasks_list", "tasks_update"]);
  await signInAs(page, "admin");
  await expect
    .poll(() => toolNames(page))
    .toEqual([
      "notes_create",
      "notes_delete",
      "notes_search",
      "reports_generate",
      "tasks_list",
      "tasks_update",
    ]);
});

test("form invocation runs a tool and the call log shows it", async ({ page }) => {
  await signInAs(page, "viewer");
  await page.getByTestId("tool-notes_search").click();
  await page.getByTestId("field-query").fill("pricing");
  await page.getByTestId("run-tool").click();
  await expect(page.getByTestId("tool-result")).toContainText("Pricing notes");
  await page.getByTestId("tab-log").click();
  await expect(page.getByTestId("call-row").first()).toContainText("notes_search");
});

test("a durable task reports progress over Socket.IO and completes", async ({ page }) => {
  await signInAs(page, "admin");
  await page.getByTestId("tool-reports_generate").click();
  await page.getByTestId("field-from").fill("2026-01-01");
  await page.getByTestId("field-to").fill("2026-01-31");
  await page.getByTestId("field-pages").fill("8");
  await page.getByTestId("run-task").click();
  await expect(page.getByTestId("task-status")).toContainText("rendering page", {
    timeout: 20_000,
  });
  await expect(page.getByTestId("task-state")).toHaveText("completed", { timeout: 30_000 });
  await expect(page.getByTestId("task-status")).toContainText("files.example.test/reports/");
});

test("chat calls a tool through toAiSdkTools, limited by role", async ({ page }) => {
  await signInAs(page, "member");
  await page.getByTestId("tab-chat").click();
  await page.getByTestId("chat-input").fill("find notes about pricing");
  await page.getByTestId("chat-send").click();
  await expect(page.getByTestId("chat-messages")).toContainText("Pricing notes", {
    timeout: 20_000,
  });
  await page.getByTestId("chat-input").fill("generate a report");
  await page.getByTestId("chat-send").click();
  await expect(page.getByTestId("chat-messages")).toContainText("not available for your role");
});

test("charts render", async ({ page }) => {
  await signInAs(page, "owner");
  await page.getByTestId("tab-charts").click();
  await expect(page.getByTestId("chart-latency").locator("canvas")).toBeVisible();
  await expect(page.getByTestId("chart-usage").locator("canvas")).toBeVisible();
});
