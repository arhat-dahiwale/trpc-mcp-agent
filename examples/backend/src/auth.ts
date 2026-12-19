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
  plugins: [
    organization({
      ac,
      roles,
    }),
    bearer(),
  ],
});

export type Auth = typeof auth;
