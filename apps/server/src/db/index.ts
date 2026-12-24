import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { resolve } from "node:path";
import { config, ROOT } from "../config.ts";
import * as schema from "./schema.ts";

export function openDatabase(path: string) {
  const sqlite = new Database(path);
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = ON");
  const db = drizzle(sqlite, { schema });
  migrate(db, { migrationsFolder: resolve(ROOT, "apps/server/drizzle") });
  return db;
}

export type Db = ReturnType<typeof openDatabase>;
export const db = openDatabase(config.databasePath);
