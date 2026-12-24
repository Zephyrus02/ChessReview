import { and, asc, desc, eq, ne } from "drizzle-orm";
import { cpus } from "node:os";
import { config } from "../config.ts";
import type { Db } from "../db/index.ts";
import { game, job } from "../db/schema.ts";
import { Engine } from "../engine/uci.ts";
import { analyseGame, prefill } from "./analyse.ts";
import { saveReview } from "./save.ts";

export const DEPTHS = [14, 16, 18];

/** Several one-thread engines searching different positions are far quicker than one with many threads. */
const WORKERS = Math.max(1, cpus().length - 2);

async function startEngine() {
  const engine = new Engine(config.stockfishPath);
  await engine.init({ Threads: 1, Hash: 64 });
  return engine;
}

/** Reviews one game at a time, taking turns between users. */
export function createQueue(db: Db, createEngine: () => Promise<Engine> = startEngine) {
  let working: Promise<void> | null = null;
  let lastUser = "";

  // Anything left running by a previous process starts again. Cached positions make it cheap.
  db.update(job).set({ status: "queued" }).where(eq(job.status, "running")).run();

  /** Seconds taken by recent reviews, for estimating how long the queue will last. */
  const recent: number[] = [];

  // A game someone is waiting to read comes before bulk work; otherwise users take turns.
  const nextJob = () => {
    const queued = eq(job.status, "queued");
    const order = [desc(job.priority), asc(job.createdAt)];
    const first = db.select().from(job).where(queued).orderBy(...order).get();
    if (!first) return undefined;
    return (
      db.select().from(job).where(and(queued, eq(job.priority, first.priority), ne(job.userId, lastUser))).orderBy(...order).get() ??
      first
    );
  };

  async function run(current: typeof job.$inferSelect) {
    const mine = eq(job.gameId, current.gameId);
    let engines: Engine[] = [];
    const started = Date.now();
    try {
      const target = db.select().from(game).where(eq(game.id, current.gameId)).get();
      if (!target) return;
      db.update(job).set({ status: "running" }).where(mine).run();
      engines = await Promise.all(Array.from({ length: WORKERS }, createEngine));
      const engineName = engines[0]!.name;
      const shared = { db, engineName, pgn: target.pgn, depth: current.depth };
      // A cancelled or deleted job has no row left to update.
      const finished = await prefill({
        ...shared, engines,
        onProgress: (done, total) => db.update(job).set({ done, total }).where(mine).run().changes > 0,
      });
      const result = finished ? await analyseGame({ ...shared, engine: engines[0]! }) : null;
      if (!result) return;
      db.transaction((tx) => {
        if (tx.delete(job).where(mine).run().changes) saveReview(tx, current.gameId, current.depth, engineName, result);
      });
      recent.push((Date.now() - started) / 1000);
      if (recent.length > 10) recent.shift();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      db.update(job).set({ status: "error", error: message }).where(mine).run();
    } finally {
      engines.forEach((engine) => engine.quit());
    }
  }

  async function drain() {
    for (let current = nextJob(); current; current = nextJob()) {
      lastUser = current.userId;
      await run(current);
    }
  }

  /** Starts working through the queue if not already doing so. */
  function wake(): Promise<void> {
    // Cleared in finally(), which runs later even if there was nothing to do.
    working ??= drain().finally(() => (working = null));
    return working;
  }

  function add(userId: string, gameId: number, depth: number, priority = 0) {
    const row = { gameId, userId, depth, priority, status: "queued" as const, done: 0, total: 0, error: null, createdAt: Date.now() };
    const existing = db.select().from(job).where(eq(job.gameId, gameId)).get();
    if (!existing) db.insert(job).values(row).run();
    else if (existing.status === "error") db.update(job).set(row).where(eq(job.gameId, gameId)).run();
    else if (priority > existing.priority) db.update(job).set({ priority }).where(eq(job.gameId, gameId)).run();
    void wake();
  }

  const secondsPerGame = () => (recent.length ? recent.reduce((a, b) => a + b, 0) / recent.length : null);

  return { add, wake, secondsPerGame };
}

export type Queue = ReturnType<typeof createQueue>;
