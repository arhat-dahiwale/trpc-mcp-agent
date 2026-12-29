import type { TaskPrincipal } from "./types.js";

/**
 * Largest accepted serialized principal: UTF-8 bytes of its JSON form.
 * @experimental
 */
export const MAX_PRINCIPAL_SIZE = 4096;

const utf8 = new TextEncoder();

/**
 * Thrown by `normalizePrincipal` for a principal that cannot be stored.
 * @experimental
 */
export class TaskPrincipalError extends Error {
  override readonly name = "TaskPrincipalError";
}

function isClaimValue(value: unknown): boolean {
  if (typeof value === "string" || typeof value === "boolean") return true;
  if (typeof value === "number") return Number.isFinite(value);
  return Array.isArray(value) && value.every((v) => typeof v === "string");
}

/**
 * Validate and copy a principal into plain JSON. Rejects functions, class
 * instances (a `Request`, a `Date`), nested objects in claims, and anything
 * over `MAX_PRINCIPAL_SIZE` once serialized. It cannot detect a token stored
 * in a string: store the subject, never credentials.
 * @experimental
 */
export function normalizePrincipal(value: unknown): TaskPrincipal {
  if (
    typeof value !== "object" ||
    value === null ||
    Object.getPrototypeOf(value) !== Object.prototype
  ) {
    throw new TaskPrincipalError("Task principal must be a plain object.");
  }
  const raw = value as Record<string, unknown>;
  if (typeof raw.id !== "string" || raw.id.length === 0) {
    throw new TaskPrincipalError("Task principal needs a non-empty string id.");
  }
  if (raw.tenantId !== undefined && typeof raw.tenantId !== "string") {
    throw new TaskPrincipalError("Task principal tenantId must be a string.");
  }
  for (const key of Object.keys(raw)) {
    if (key !== "id" && key !== "tenantId" && key !== "claims") {
      throw new TaskPrincipalError(`Unexpected task principal field "${key}".`);
    }
  }
  let claims: Record<string, string | number | boolean | readonly string[]> | undefined;
  if (raw.claims !== undefined) {
    if (
      typeof raw.claims !== "object" ||
      raw.claims === null ||
      Object.getPrototypeOf(raw.claims) !== Object.prototype
    ) {
      throw new TaskPrincipalError("Task principal claims must be a plain object.");
    }
    claims = {};
    for (const [key, claim] of Object.entries(raw.claims as Record<string, unknown>)) {
      // JSON.parse makes "__proto__" an own key; assigning it below would
      // replace the copy's prototype and drop the claim without a word.
      if (key === "__proto__") {
        throw new TaskPrincipalError('Task principal claims may not be named "__proto__".');
      }
      if (!isClaimValue(claim)) {
        throw new TaskPrincipalError(
          `Task principal claim "${key}" is not a string, number, boolean or string[].`,
        );
      }
      claims[key] = Array.isArray(claim)
        ? [...(claim as string[])]
        : (claim as string | number | boolean);
    }
  }
  const principal: TaskPrincipal = {
    id: raw.id,
    ...(raw.tenantId !== undefined ? { tenantId: raw.tenantId as string } : {}),
    ...(claims !== undefined ? { claims } : {}),
  };
  // Bytes, not string length: "é" is 1 UTF-16 unit but 2 bytes in Redis.
  if (utf8.encode(JSON.stringify(principal)).length > MAX_PRINCIPAL_SIZE) {
    throw new TaskPrincipalError(`Task principal exceeds ${MAX_PRINCIPAL_SIZE} bytes.`);
  }
  return principal;
}

/**
 * The ownership key: id and tenant only, never claims (claims may change between requests).
 * @experimental
 */
export function principalKey(principal: TaskPrincipal): string {
  return JSON.stringify([principal.tenantId ?? null, principal.id]);
}
