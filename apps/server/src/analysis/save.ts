import { CLASSIFIER_VERSION, motifs } from "@chess/core";
import { eq, lt } from "drizzle-orm";
import type { Db } from "../db/index.ts";
import { analysis, game, move } from "../db/schema.ts";
import { analyseGame, type Review } from "./analyse.ts";

type Writer = Pick<Db, "insert" | "delete">;

export function saveReview(db: Writer, gameId: number, depth: number, engine: string, review: Review) {
  db.delete(analysis).where(eq(analysis.gameId, gameId)).run();
  const { id } = db.insert(analysis).values({
    gameId, depth, engine, classifierVersion: CLASSIFIER_VERSION,
    whiteAccuracy: review.whiteAccuracy, blackAccuracy: review.blackAccuracy,
    finalLines: review.finalLines, createdAt: Date.now(),
  }).returning().get();
  for (const m of review.moves) db.insert(move).values({ analysisId: id, ...m, motifs: motifs(m) }).run();
}

/** Redoes saved reviews after the labelling rules change, from cached engine output alone. */
export async function relabelOutdated(db: Db): Promise<number> {
  const rows = db.select().from(analysis).innerJoin(game, eq(analysis.gameId, game.id))
    .where(lt(analysis.classifierVersion, CLASSIFIER_VERSION)).all();
  const noEngine = { analyse: () => Promise.reject(new Error("Not in the cache")) };
  let done = 0;
  for (const row of rows) {
    const { gameId, depth, engine } = row.analysis;
    try {
      const review = await analyseGame({ db, engine: noEngine, engineName: engine, pgn: row.game.pgn, depth });
      if (!review) continue;
      db.transaction((tx) => saveReview(tx, gameId, depth, engine, review));
      done++;
    } catch {
      // Keep the old review; the screen says it was made with older rules.
    }
  }
  return done;
}
