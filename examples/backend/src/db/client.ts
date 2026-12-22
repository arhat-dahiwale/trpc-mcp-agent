import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import { env } from "../env.js";
import * as schema from "./schema.js";

/** One pool per process, shared by Drizzle and Better Auth. */
export const pool = new pg.Pool({ connectionString: env.databaseUrl, max: 10 });

export const db = drizzle({ client: pool, schema });
export type Db = typeof db;
export { schema };
