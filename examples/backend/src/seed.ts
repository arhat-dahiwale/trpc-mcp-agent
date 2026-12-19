/**
 * Seed data (DATA.md section 4): 1 organization, 4 users (one per role),
 * 20 notes, 10 tasks. Idempotent: does nothing if the demo org exists.
 *
 * DEMO ONLY: the users share a published demo password so the playground
 * can offer one-click sign-in. Never run this against a real deployment.
 */

import { resolve } from "node:path";
import { auth } from "./auth.js";
import type { Role } from "./context.js";
import { db, pool, schema } from "./db/client.js";

export const DEMO_PASSWORD = "demo-password-1";
export const DEMO_ORG_SLUG = "demo";
export const DEMO_USERS: ReadonlyArray<{ email: string; name: string; role: Role }> = [
  { email: "owner@demo.test", name: "Olive Owner", role: "owner" },
  { email: "admin@demo.test", name: "Adam Admin", role: "admin" },
  { email: "member@demo.test", name: "Mia Member", role: "member" },
  { email: "viewer@demo.test", name: "Victor Viewer", role: "viewer" },
];

const NOTE_TOPICS = [
  "pricing",
  "roadmap",
  "onboarding",
  "security review",
  "incident retro",
  "hiring plan",
  "Q3 goals",
  "customer feedback",
  "release notes",
  "design system",
];

export async function seed(): Promise<{ created: boolean; organizationId: string }> {
  const existing = await pool.query<{ id: string }>(`select id from organization where slug = $1`, [
    DEMO_ORG_SLUG,
  ]);
  if (existing.rows[0] !== undefined)
    return { created: false, organizationId: existing.rows[0].id };

  const ids: Record<Role, string> = { owner: "", admin: "", member: "", viewer: "" };
  for (const u of DEMO_USERS) {
    const result = await auth.api.signUpEmail({
      body: { email: u.email, password: DEMO_PASSWORD, name: u.name },
    });
    ids[u.role] = result.user.id;
  }

  const org = await auth.api.createOrganization({
    body: { name: "Demo Org", slug: DEMO_ORG_SLUG, userId: ids.owner },
  });
  if (org === null) throw new Error("organization not created");
  for (const role of ["admin", "member", "viewer"] as const) {
    await auth.api.addMember({ body: { userId: ids[role], role, organizationId: org.id } });
  }

  await db.insert(schema.notes).values(
    Array.from({ length: 20 }, (_, i) => {
      const topic = NOTE_TOPICS[i % NOTE_TOPICS.length] as string;
      return {
        organizationId: org.id,
        authorId: [ids.owner, ids.admin, ids.member][i % 3] as string,
        title: `${topic[0]?.toUpperCase()}${topic.slice(1)} notes #${Math.floor(i / NOTE_TOPICS.length) + 1}`,
        body: `Working notes about ${topic}. Owner: ${["Olive", "Adam", "Mia"][i % 3]}.`,
        tags: [topic.split(" ")[0] as string],
      };
    }),
  );
  await db.insert(schema.todos).values(
    Array.from({ length: 10 }, (_, i) => ({
      organizationId: org.id,
      assigneeId: [ids.member, ids.admin][i % 2] as string,
      title: `Follow up on ${NOTE_TOPICS[i]}`,
      status: (["todo", "doing", "done"] as const)[i % 3],
    })),
  );
  return { created: true, organizationId: org.id };
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  const result = await seed();
  await pool.end();
  console.warn(
    result.created ? `[seed] demo org ${result.organizationId} created` : "[seed] already seeded",
  );
}
