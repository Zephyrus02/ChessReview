import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { availableParallelism } from "node:os";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");

const envFile = resolve(ROOT, ".env");
const production = process.env.NODE_ENV === "production";

// In development, create a private session secret on first run.
if (!existsSync(envFile) && !process.env.BETTER_AUTH_SECRET && !production) {
  writeFileSync(envFile, `BETTER_AUTH_SECRET=${randomBytes(32).toString("base64url")}\n`, { mode: 0o600 });
}
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, "utf8").split("\n")) {
    const m = /^([A-Z_]+)=(.*)$/.exec(line.trim());
    if (m) process.env[m[1]!] ??= m[2];
  }
}
if (!process.env.BETTER_AUTH_SECRET) throw new Error("BETTER_AUTH_SECRET is not set");

export const config = {
  production,
  port: Number(process.env.PORT ?? 3001),
  host: process.env.HOST ?? "127.0.0.1",
  baseUrl: process.env.APP_URL ?? "http://localhost:5173",
  secret: process.env.BETTER_AUTH_SECRET,
  databasePath: process.env.DATABASE_PATH ?? resolve(ROOT, "data/chess.db"),
  puzzlePath: process.env.PUZZLE_PATH ?? resolve(dirname(process.env.DATABASE_PATH ?? resolve(ROOT, "data/chess.db")), "puzzles.db"),
  /** Set ALLOW_SIGNUP=false once everyone who should have a login has one. */
  allowSignup: process.env.ALLOW_SIGNUP !== "false",
  /** Behind a reverse proxy, take the visitor's address from the header it sets. */
  trustProxy: process.env.TRUST_PROXY === "true",
  engineWorkers: Number(process.env.ENGINE_WORKERS) || Math.max(1, availableParallelism() - 2),
  backupPath: process.env.BACKUP_PATH ?? resolve(dirname(process.env.DATABASE_PATH ?? resolve(ROOT, "data/chess.db")), "backups"),
  stockfishPath: process.env.STOCKFISH_PATH ?? "stockfish",
};

mkdirSync(dirname(config.databasePath), { recursive: true });
