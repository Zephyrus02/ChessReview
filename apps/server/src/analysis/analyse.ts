import { gameAccuracy, judgeMove, parsePgn, storedLines, type RawLine, type StoredLine } from "@chess/core";
import { Chess } from "chess.js";
import { and, desc, eq, gte } from "drizzle-orm";
import type { Db } from "../db/index.ts";
import { positionCache, type move } from "../db/schema.ts";
import type { Engine } from "../engine/uci.ts";
import { inBook, positionKey } from "./book.ts";

export type Searcher = Pick<Engine, "analyse">;

async function search(db: Db, engine: Searcher, engineName: string, fen: string, depth: number, only = ""): Promise<RawLine[]> {
  const position = positionKey(fen);
  const cached = db.select().from(positionCache)
    .where(and(
      eq(positionCache.position, position), eq(positionCache.move, only),
      eq(positionCache.engine, engineName), gte(positionCache.depth, depth),
    ))
    .orderBy(desc(positionCache.depth)).get();
  if (cached) return cached.lines;

  const found = await engine.analyse(fen, depth, only ? 1 : 3, only ? [only] : []);
  const lines = found.map(({ cp, mate, moves }) => ({ cp, mate, moves: moves.slice(0, 10) }));
  if (!lines.length) throw new Error(`The engine returned nothing for ${fen}`);
  db.insert(positionCache).values({ position, move: only, depth, engine: engineName, lines }).onConflictDoNothing().run();
  return lines;
}

export type MoveResult = Omit<typeof move.$inferInsert, "analysisId">;

export interface Review {
  moves: MoveResult[];
  finalLines: StoredLine[];
  whiteAccuracy: number | null;
  blackAccuracy: number | null;
}

/**
 * Searches all of a game's positions with several engines at once, filling the cache that
 * analyseGame then reads. Return false from onProgress to stop.
 */
export async function prefill(options: {
  db: Db;
  engines: Searcher[];
  engineName: string;
  pgn: string;
  depth: number;
  onProgress?: (done: number, total: number) => boolean;
}): Promise<boolean> {
  const { db, engines, engineName, pgn, depth, onProgress } = options;
  const { plies, startFen } = parsePgn(pgn);
  const positions = [startFen, ...plies.map((p) => p.fen)];
  let next = 0;
  let done = 0;
  let stopped = false;
  await Promise.all(engines.map(async (engine) => {
    while (!stopped && next < positions.length) {
      const i = next++;
      const fen = positions[i]!;
      if (!new Chess(fen).isGameOver()) {
        const lines = await search(db, engine, engineName, fen, depth);
        const played = plies[i];
        if (played) {
          const uci = new Chess(fen).move(played.san).lan;
          if (!lines.some((l) => l.moves[0] === uci) && !new Chess(played.fen).isCheckmate()) {
            await search(db, engine, engineName, fen, depth, uci);
          }
        }
      }
      done++;
      if (onProgress && !onProgress(Math.min(done, plies.length), plies.length)) stopped = true;
    }
  }));
  return !stopped;
}

export async function analyseGame(options: {
  db: Db;
  engine: Searcher;
  engineName: string;
  pgn: string;
  depth: number;
  /** Return false to stop. */
  onProgress?: (done: number, total: number) => boolean;
}): Promise<Review | null> {
  const { db, engine, engineName, pgn, depth, onProgress } = options;
  const { plies, startFen } = parsePgn(pgn);
  const moves: MoveResult[] = [];
  let fen = startFen;
  let theory = startFen === new Chess().fen();

  for (const [ply, info] of plies.entries()) {
    if (onProgress && !onProgress(ply, plies.length)) return null;
    const uci = new Chess(fen).move(info.san).lan;
    theory &&= inBook(info.fen);
    const judged = await judgeMove(fen, uci, (at, only) => search(db, engine, engineName, at, depth, only), {
      theory,
      previous: moves.at(-1)?.played,
    });
    moves.push({ ply, ...judged });
    fen = info.fen;
  }

  const over = new Chess(fen).isGameOver();
  const finalLines = over ? [] : storedLines(await search(db, engine, engineName, fen, depth), fen);
  const side = (white: boolean) =>
    gameAccuracy(moves.filter((m) => (m.fen.split(" ")[1] === "w") === white).map((m) => m.accuracy));
  onProgress?.(plies.length, plies.length);
  return { moves, finalLines, whiteAccuracy: side(true), blackAccuracy: side(false) };
}
