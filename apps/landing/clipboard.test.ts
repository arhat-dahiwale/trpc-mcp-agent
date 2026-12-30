import { describe, expect, it, vi } from "vitest";
import { copyLabels, copyText } from "./clipboard";
import { INSTALL_COMMAND } from "./content";

describe("copy buttons", () => {
  it("copies the exact text, both install lines included", async () => {
    const writeText = vi.fn(async () => undefined);
    await expect(copyText(INSTALL_COMMAND, { writeText })).resolves.toBe("copied");
    expect(writeText).toHaveBeenCalledWith(
      "pnpm add @trpc-mcp/core @trpc-mcp/mcp @modelcontextprotocol/server @trpc/server zod\npnpm add -D tsx",
    );
  });

  it("reports a failure instead of throwing", async () => {
    const writeText = vi.fn(async () => {
      throw new DOMException("Write permission denied.", "NotAllowedError");
    });
    await expect(copyText("x", { writeText })).resolves.toBe("failed");
    await expect(copyText("x", undefined)).resolves.toBe("failed");
  });

  it("tells assistive tech what happened", () => {
    expect(copyLabels("install command", "idle")).toEqual({ text: "Copy", announce: "" });
    expect(copyLabels("install command", "copied").announce).toBe(
      "install command copied to the clipboard",
    );
    expect(copyLabels("router.ts", "failed").text).toBe("Copy failed");
  });
});
