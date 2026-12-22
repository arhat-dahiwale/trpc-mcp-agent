import { describe, expect, it } from "vitest";
import type { ToolInfo } from "./api";
import { fieldsFor, inputFrom } from "./form";

const tool: ToolInfo = {
  name: "reports_generate",
  description: "",
  type: "mutation",
  annotations: {},
  task: "optional",
  inputSchema: {
    required: ["from", "to"],
    properties: {
      from: { type: "string", format: "date" },
      to: { type: "string", format: "date" },
      format: { type: "string", enum: ["csv", "pdf"], default: "csv" },
      pages: { type: "integer", default: 5 },
      draft: { type: "boolean" },
      tags: { type: "array", items: { type: "string" } },
      extra: { type: "object" },
    },
  },
};

describe("form", () => {
  it("maps JSON Schema properties to fields", () => {
    const fields = fieldsFor(tool);
    expect(fields.map((f) => [f.name, f.kind, f.required])).toEqual([
      ["from", "text", true],
      ["to", "text", true],
      ["format", "enum", false],
      ["pages", "number", false],
      ["draft", "boolean", false],
      ["tags", "list", false],
      ["extra", "json", false],
    ]);
    expect(fields.find((f) => f.name === "pages")?.initial).toBe("5");
  });

  it("builds input, omitting empty optional fields", () => {
    const fields = fieldsFor(tool);
    expect(
      inputFrom(fields, {
        from: "2026-01-01",
        to: "2026-01-31",
        pages: "3",
        draft: "true",
        tags: "a, b",
        format: "",
        extra: '{"x":1}',
      }),
    ).toEqual({
      from: "2026-01-01",
      to: "2026-01-31",
      pages: 3,
      draft: true,
      tags: ["a", "b"],
      extra: { x: 1 },
    });
    expect(() => inputFrom(fields, { extra: "{bad" })).toThrow();
  });
});
