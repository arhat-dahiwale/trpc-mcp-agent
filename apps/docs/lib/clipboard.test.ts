import { describe, expect, it } from "vitest";
import { copyText } from "./clipboard";

describe("copyText (code block copy buttons)", () => {
  it("writes the code to the clipboard", async () => {
    const written: string[] = [];
    const ok = await copyText("pnpm add -D tsx", {
      writeText: async (text: string) => {
        written.push(text);
      },
    });
    expect(ok).toBe(true);
    expect(written).toEqual(["pnpm add -D tsx"]);
  });

  it("reports failure when the clipboard refuses", async () => {
    const refused = await copyText("x", {
      writeText: () => Promise.reject(new Error("NotAllowedError")),
    });
    expect(refused).toBe(false);
  });

  it("reports failure without a clipboard (Node has no navigator.clipboard)", async () => {
    expect(await copyText("x")).toBe(false);
  });
});
