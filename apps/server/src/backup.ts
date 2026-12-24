/** A dated copy of the database each day, keeping the newest few. */
import Database from "better-sqlite3";
import { mkdirSync, readdirSync, renameSync, rmSync } from "node:fs";
import { resolve } from "node:path";

const KEEP = 7;
const NAME = /^chess-\d{4}-\d{2}-\d{2}\.db$/;

/** Safe while the app is running. Returns the path of the copy. */
export async function backup(source: string, folder: string, now = new Date()): Promise<string> {
  mkdirSync(folder, { recursive: true });
  const target = resolve(folder, `chess-${now.toISOString().slice(0, 10)}.db`);
  const db = new Database(source, { fileMustExist: true });
  try {
    // Written aside first, so an interrupted copy never replaces a good one.
    await db.backup(`${target}.partial`);
    renameSync(`${target}.partial`, target);
  } finally {
    db.close();
  }
  for (const old of readdirSync(folder).filter((f) => NAME.test(f)).sort().slice(0, -KEEP)) rmSync(resolve(folder, old));
  return target;
}
