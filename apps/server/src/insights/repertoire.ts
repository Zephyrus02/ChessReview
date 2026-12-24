/** The positions you keep reaching in the opening, and the moves you choose to learn there. */
import { positionId, type RepertoirePosition } from "@chess/core";
import { Chess } from "chess.js";
import { and, eq } from "drizzle-orm";
import { inBook } from "../analysis/book.ts";
import type { Db } from "../db/index.ts";
import { game, repertoire } from "../db/schema.ts";

const PLIES = 14;
const MIN_TIMES = 4;
const MAX_POSITIONS = 30;
/** Days until the next drill, by how many times in a row you got it right. */
const DELAYS = [0, 1, 3, 7, 14, 30];

interface Seen {
  color: "white" | "black";
  fen: string;
  path: string[];
  times: number;
  moves: Map<string, { san: string; times: number; points: number }>;
}

const cache = new Map<string, Seen[]>();

function commonPositions(db: Db, accountId: number): Seen[] {
  const games = db.select().from(game).where(eq(game.accountId, accountId)).all();
  const key = `${accountId}:${games.length}:${Math.max(0, ...games.map((g) => g.id))}`;
  const known = cache.get(key);
  if (known) return known;

  const seen = new Map<string, Seen>();
  // Walking the same opening moves again and again is common, so remember each step.
  const steps = new Map<string, { fen: string; san: string; uci: string } | null>();
  for (const g of games) {
    const sans = (g.pgn.split("\n\n")[1] ?? "").replace(/\{[^}]*\}/g, "").split(/\s+/).filter((t) => /^[a-hKQRBNO]/.test(t));
    let fen = new Chess().fen();
    const path: string[] = [];
    for (const [ply, san] of sans.slice(0, PLIES).entries()) {
      const stepKey = `${fen}|${san}`;
      let step = steps.get(stepKey);
      if (step === undefined) {
        try {
          const chess = new Chess(fen);
          const made = chess.move(san);
          step = { fen: chess.fen(), san: made.san, uci: made.lan };
        } catch {
          step = null;
        }
        steps.set(stepKey, step);
      }
      if (!step) break;
      if ((ply % 2 === 0) === (g.color === "white")) {
        const id = `${g.color} ${positionId(fen)}`;
        const entry = seen.get(id) ?? { color: g.color, fen, path: [...path], times: 0, moves: new Map() };
        entry.times++;
        const move = entry.moves.get(step.uci) ?? { san: step.san, times: 0, points: 0 };
        move.times++;
        move.points += g.outcome === "win" ? 1 : g.outcome === "draw" ? 0.5 : 0;
        entry.moves.set(step.uci, move);
        seen.set(id, entry);
      }
      path.push(step.san);
      fen = step.fen;
    }
  }
  const result = [...seen.values()].filter((s) => s.times >= MIN_TIMES).sort((a, b) => b.times - a.times);
  cache.clear();
  cache.set(key, result);
  return result;
}

const sanAt = (fen: string, uci: string) =>
  new Chess(fen).move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }).san;

export function repertoireFor(db: Db, accountId: number): RepertoirePosition[] {
  const chosen = new Map(
    db.select().from(repertoire).where(eq(repertoire.accountId, accountId)).all().map((r) => [`${r.color} ${r.position}`, r]),
  );
  const out: RepertoirePosition[] = [];
  for (const s of commonPositions(db, accountId)) {
    const mine = chosen.get(`${s.color} ${positionId(s.fen)}`);
    if (out.length >= MAX_POSITIONS && !mine) continue;
    const book = new Chess(s.fen).moves({ verbose: true }).filter((m) => inBook(m.after)).map((m) => ({ uci: m.lan, san: m.san }));
    out.push({
      color: s.color,
      fen: s.fen,
      path: s.path,
      times: s.times,
      yours: [...s.moves].map(([uci, m]) => ({
        uci, san: m.san, times: m.times, score: m.points / m.times, book: book.some((b) => b.uci === uci),
      })).sort((a, b) => b.times - a.times),
      book,
      chosen: mine ? { uci: mine.move, san: sanAt(s.fen, mine.move), box: mine.box, nextDue: mine.nextDue } : null,
    });
  }
  return out;
}

/** False when the move is not legal there. */
export function chooseMove(db: Db, accountId: number, fen: string, uci: string): boolean {
  let color: "white" | "black";
  try {
    const chess = new Chess(fen);
    color = chess.turn() === "w" ? "white" : "black";
    chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  } catch {
    return false;
  }
  const row = { accountId, position: positionId(fen), color, move: uci, box: 0, nextDue: Date.now() };
  db.insert(repertoire).values(row)
    .onConflictDoUpdate({ target: [repertoire.accountId, repertoire.position], set: { move: uci, box: 0, nextDue: row.nextDue } })
    .run();
  return true;
}

export function recordDrill(db: Db, accountId: number, fen: string, correct: boolean, now = Date.now()) {
  const where = and(eq(repertoire.accountId, accountId), eq(repertoire.position, positionId(fen)));
  const row = db.select().from(repertoire).where(where).get();
  if (!row) return;
  const box = correct ? Math.min(DELAYS.length - 1, row.box + 1) : 0;
  db.update(repertoire).set({ box, nextDue: now + DELAYS[box]! * 86_400_000 }).where(where).run();
}
