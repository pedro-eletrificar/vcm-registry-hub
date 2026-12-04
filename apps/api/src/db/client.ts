import { Kysely, PostgresDialect } from "kysely";
import pg from "pg";
import type { DB } from "./schema.js";

const pool = new pg.Pool(
  process.env.DATABASE_URL
    ? { connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } }
    : {
        host: process.env.PGHOST ?? "localhost",
        port: Number(process.env.PGPORT ?? 5432),
        database: process.env.PGDATABASE ?? "vcm_registry",
        user: process.env.PGUSER ?? "vcm",
        password: process.env.PGPASSWORD ?? "vcm",
      }
);

export const db = new Kysely<DB>({
  dialect: new PostgresDialect({ pool }),
});
