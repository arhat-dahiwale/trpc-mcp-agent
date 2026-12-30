import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { DEMO_USERS } from "./api";
import { ROLES } from "./roles";

const policy = readFileSync(
  fileURLToPath(new URL("../../../examples/backend/src/policy.ts", import.meta.url)),
  "utf8",
);

/** tool -> roles, parsed from the backend's VISIBILITY table. */
function visibility(): Map<string, string[]> {
  const table = new Map<string, string[]>();
  for (const [, tool, roles] of policy.matchAll(/^\s+(\w+): \[([^\]]*)\],$/gm)) {
    table.set(
      tool!,
      [...roles!.matchAll(/"(\w+)"/g)].map((m) => m[1]!),
    );
  }
  return table;
}

describe("role cards", () => {
  it("list exactly the tools the backend's policy shows each role", () => {
    const table = visibility();
    expect(table.size).toBe(6);
    for (const [role, info] of Object.entries(ROLES)) {
      const expected = [...table].filter(([, roles]) => roles.includes(role)).map(([t]) => t);
      expect([...info.tools].sort(), role).toEqual(expected.sort());
    }
  });

  it("name every tool a restricted role can use", () => {
    for (const tool of ROLES.viewer.tools) expect(ROLES.viewer.sees).toContain(tool);
    expect(ROLES.member.sees).toMatch(/no deletes, no reports/i);
  });

  it("cover the four demo users", () => {
    expect(DEMO_USERS.map((u) => u.role)).toEqual(Object.keys(ROLES));
  });
});
