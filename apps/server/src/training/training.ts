import {
  openingFamily, planSet, ratingAfter, RETRY_DAYS, type DrillKind, type TrainingItem, type TrainingSet, type Weakness,
} from "@chess/core";
import { and, eq } from "drizzle-orm";
import type { Db } from "../db/index.ts";
import { attempt, trainer } from "../db/schema.ts";
import { loadGames, summarise } from "../insights/insights.ts";
import type { Puzzle, PuzzleStore } from "./puzzles.ts";

const SIZE = 10;
const MAX_REPEATS = 4;
/** Games on the "lately" side of a trend. */
const RECENT = 10;

const item = (p: Puzzle, kind: DrillKind, extra: Partial<TrainingItem>): TrainingItem => ({
  id: p.id, kind, fen: p.fen, moves: p.moves.split(" "), rating: p.rating, seconds: null, repeat: false, why: null, ...extra,
});

export function trainingSet(db: Db, accountId: number, store: PuzzleStore | null, now = Date.now()): TrainingSet {
  const { games, reviewed } = loadGames(db, accountId);
  const all = summarise(games, reviewed, 0);
  const tried = db.select().from(attempt).where(eq(attempt.accountId, accountId)).all();
  // Puzzle ratings run higher than Chess.com ones, so start a little above.
  const rating = db.select().from(trainer).where(eq(trainer.accountId, accountId)).get()?.rating
    ?? Math.max(600, Math.min(2000, (games.at(-1)?.userRating ?? 600) + 200));

  const trend = (id: string): Weakness["trend"] => {
    if (reviewed.length < RECENT * 2) return null;
    const perGame = (part: typeof reviewed) => {
      const [role, kind] = id.split(":");
      const found = summarise(games, part, 0).tactics.find((t) => t.role === role && t.kind === kind);
      return (found?.count ?? 0) / part.length;
    };
    if (!/^(allowed|missed):/.test(id)) return null;
    return { recent: perGame(reviewed.slice(-RECENT)), earlier: perGame(reviewed.slice(0, -RECENT)) };
  };
  const weaknesses = all.findings.slice(0, 4).map((f) => ({ id: f.id, title: f.title, detail: f.detail, trend: trend(f.id) }));

  const items: TrainingItem[] = [];
  if (store) {
    for (const due of tried.filter((t) => t.nextDue !== null && t.nextDue <= now).sort((a, b) => a.nextDue! - b.nextDue!)) {
      const puzzle = store.get(due.puzzleId);
      if (puzzle && items.length < MAX_REPEATS) items.push(item(puzzle, due.kind, { repeat: true, why: "You missed this one before." }));
    }
    const skip = new Set([...tried.map((t) => t.puzzleId), ...items.map((i) => i.id)]);
    const openings = all.openings.map((o) => openingFamily(o.name).replace(/'/g, "").replace(/ /g, "_"));
    for (const slot of planSet(all.findings, SIZE - items.length)) {
      const puzzle = store.pick({ themes: slot.themes, rating, skip, openings, withoutMate: slot.kind === "convert" });
      if (!puzzle) continue;
      skip.add(puzzle.id);
      const finding = all.findings.find((f) => f.id === slot.reason);
      items.push(item(puzzle, slot.kind, {
        seconds: slot.seconds ?? null,
        why: finding ? `${finding.title}. ${finding.detail}` : "A basic every set starts with until more games are analysed.",
      }));
    }
  }
  return {
    ready: !!store, rating, analysedGames: all.analysedGames, weaknesses, items,
    tried: tried.length, solved: tried.filter((t) => t.solved).length,
  };
}

/** Saves the outcome and returns the new puzzle rating. */
export function recordAttempt(
  db: Db, accountId: number, puzzle: Puzzle, kind: DrillKind, solved: boolean, fallbackRating: number, now = Date.now(),
): number {
  const where = and(eq(attempt.accountId, accountId), eq(attempt.puzzleId, puzzle.id), eq(attempt.kind, kind));
  const before = db.select().from(attempt).where(where).get();
  let rating = db.select().from(trainer).where(eq(trainer.accountId, accountId)).get()?.rating ?? fallbackRating;
  // Only a first try says anything about your level.
  if (!before) rating = ratingAfter(rating, puzzle.rating, solved);
  db.insert(trainer).values({ accountId, rating }).onConflictDoUpdate({ target: trainer.accountId, set: { rating } }).run();

  // Failing starts the schedule again; each later success moves along it until it is done.
  const box = !solved ? 0 : before && before.nextDue !== null ? before.box + 1 : RETRY_DAYS.length;
  const days = RETRY_DAYS[box];
  const row = { solved, box, nextDue: days === undefined ? null : now + days * 86_400_000, updatedAt: now };
  db.insert(attempt).values({ accountId, puzzleId: puzzle.id, kind, ...row })
    .onConflictDoUpdate({ target: [attempt.accountId, attempt.puzzleId, attempt.kind], set: row }).run();
  return rating;
}
