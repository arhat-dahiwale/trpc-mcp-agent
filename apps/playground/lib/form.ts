/**
 * JSON Schema -> simple form fields, and form values -> tool input.
 * Covers what the demo tools use (string, number/integer, boolean, enum,
 * string arrays, date strings); anything else falls back to raw JSON.
 */

import type { JsonSchemaProperty, ToolInfo } from "./api";

export type FieldKind = "text" | "number" | "boolean" | "enum" | "list" | "json";

export interface Field {
  name: string;
  kind: FieldKind;
  required: boolean;
  options?: string[];
  placeholder?: string;
  initial: string;
}

function typeOf(p: JsonSchemaProperty): string | undefined {
  return Array.isArray(p.type) ? p.type.find((t) => t !== "null") : p.type;
}

export function fieldsFor(tool: ToolInfo): Field[] {
  const props = tool.inputSchema.properties ?? {};
  const required = new Set(tool.inputSchema.required ?? []);
  return Object.entries(props).map(([name, p]) => {
    const t = typeOf(p);
    const initial =
      p.default === undefined
        ? ""
        : typeof p.default === "string"
          ? p.default
          : JSON.stringify(p.default);
    const base = { name, required: required.has(name), initial };
    if (Array.isArray(p.enum)) return { ...base, kind: "enum", options: p.enum.map(String) };
    if (t === "string")
      return {
        ...base,
        kind: "text",
        ...(p.format === "date" ? { placeholder: "YYYY-MM-DD" } : {}),
      };
    if (t === "number" || t === "integer") return { ...base, kind: "number" };
    if (t === "boolean")
      return { ...base, kind: "boolean", initial: p.default === true ? "true" : "false" };
    if (t === "array" && p.items?.type === "string") {
      return {
        ...base,
        kind: "list",
        placeholder: "comma separated",
        initial: Array.isArray(p.default) ? p.default.join(", ") : "",
      };
    }
    return { ...base, kind: "json" };
  });
}

/** Build the tool input; empty optional fields are omitted so schema defaults apply. */
export function inputFrom(
  fields: Field[],
  values: Record<string, string>,
): Record<string, unknown> {
  const input: Record<string, unknown> = {};
  for (const field of fields) {
    const raw = (values[field.name] ?? "").trim();
    if (raw === "" && field.kind !== "boolean") continue;
    switch (field.kind) {
      case "number":
        input[field.name] = Number(raw);
        break;
      case "boolean":
        input[field.name] = raw === "true";
        break;
      case "list":
        input[field.name] = raw
          .split(",")
          .map((s) => s.trim())
          .filter((s) => s !== "");
        break;
      case "json":
        input[field.name] = JSON.parse(raw) as unknown;
        break;
      default:
        input[field.name] = raw;
    }
  }
  return input;
}
