/**
 * Better Auth: email + password, organizations with roles, and bearer
 * tokens (so MCP clients can send `Authorization: Bearer <session token>`).
 *
 * Verified against better-auth 1.7.30 type declarations: `betterAuth`,
 * `organization({ ac, roles })` with `defaultAc`/`ownerAc`/`adminAc`/`memberAc`
 * from `better-auth/plugins/organization/access`, `bearer()`, `getMigrations`
 * from `better-auth/db/migration`, `toNodeHandler`/`fromNodeHeaders` from
 * `better-auth/node`.
 */

import { betterAuth } from "better-auth";
import { bearer } from "better-auth/plugins/bearer";
import { organization } from "better-auth/plugins/organization";
import { createAccessControl } from "better-auth/plugins/access";
import {
  adminAc,
  defaultStatements,
  memberAc,
  ownerAc,
} from "better-auth/plugins/organization/access";
import { env } from "./env.js";
import { pool } from "./db/client.js";

// Roles are the plugin defaults plus "viewer" (read-only: no organization
// permissions). Tool visibility per role is the tRPC policy, not this.
const ac = createAccessControl({ ...defaultStatements });
const roles = {
  owner: ac.newRole({ ...ownerAc.statements }),
  admin: ac.newRole({ ...adminAc.statements }),
  member: ac.newRole({ ...memberAc.statements }),
  viewer: ac.newRole({ organization: [], member: [], invitation: [] }),
};

export const auth = betterAuth({
  database: pool,
  secret: env.authSecret,
  baseURL: env.publicUrl,
  trustedOrigins: [env.publicUrl],
  emailAndPassword: { enabled: true },
  // Rate limiting stays on (Better Auth enables it in production). The demo
  // switches roles with one click, so sign-in allows more than the default.
  rateLimit: { customRules: { "/sign-in/email": { window: 60, max: 30 } } },
  // Behind the playground: its server (apps/playground/server.ts) sets
  // x-forwarded-for to the address of the connection and drops any value the
  // client sent; Next's rewrites pass headers through unchanged. In the
  // compose stack the backend is reachable only through the playground. If
  // you expose the backend directly or put another proxy in front, configure
  // trustedProxies instead, or clients can choose their own address.
  advanced: { ipAddress: { ipAddressHeaders: ["x-forwarded-for"] } },
  plugins: [
    organization({
      ac,
      roles,
    }),
    bearer(),
  ],
});

export type Auth = typeof auth;
