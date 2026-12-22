---
"@trpc-mcp/mcp": minor
---

**Breaking:** `createHttpHandler` requires `auth: "custom" | "none"` (API review finding 6).

- `"custom"`: your `createContext` authenticates each request. `"none"`: the endpoint is deliberately open. The handler authenticates nothing itself; the option records the decision in code.
- A missing or unknown value throws a `TypeError` when the handler is created.
- Removed the creation-time warning that guessed from the `createContext` source text, and the `suppressAuthWarning` option that silenced it. Replace `suppressAuthWarning: true` with `auth: "custom"`.
- New exported type `HttpAuthMode`.
