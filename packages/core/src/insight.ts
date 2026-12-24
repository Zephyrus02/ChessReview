/** Threats, key moments and how players at a rating actually fare. */
import { Chess } from "chess.js";
import { applyUci, type Judgement } from "./judge.ts";
import { expectedPoints, type Label } from "./review.ts";
import { bestCapture, NAME, passTurn } from "./tactics.ts";
import type { RawLine } from "./uci.ts";

export interface Threat {
  uci: string;
  text: string;
}

/** What the other side would do with a free move, if it would matter. Null while in check. */
export async function findThreat(fen: string, search: (fen: string) => Promise<RawLine[]>): Promise<Threat | null> {
  const flipped = passTurn(fen);
  if (!flipped || new Chess(flipped).isGameOver()) return null;
  const [now] = await search(fen);
  const [free] = await search(flipped);
  if (!now || !free) return null;
  const gain = expectedPoints(free) - (1 - expectedPoints(now));
  const chess = new Chess(flipped);
  const capture = bestCapture(chess);
  const move = applyUci(new Chess(flipped), free.moves[0]!);
  const mates = free.mate !== null && free.mate > 0;
  const wins = capture && capture.square === move.to && capture.gain >= 2;
  // Having the move is always worth something, so small gains are not threats.
  if (!mates && !(gain >= 0.1 && (wins || move.san.endsWith("+"))) && gain < 0.2) return null;
  const what = move.san.endsWith("#") ? "checkmate"
    : mates ? `a forced mate starting with ${move.san}`
    : wins ? `${move.san}, winning the ${NAME[capture.piece]} on ${capture.square}`
    : move.san;
  return { uci: free.moves[0]!, text: `The threat is ${what}.` };
}

/** Up to five moves that did most to decide the game, in order. */
export function keyMoments(moves: Pick<Judgement, "label" | "pointsLost">[]): number[] {
  const star: Partial<Record<Label, number>> = { brilliant: 0.4, critical: 0.25 };
  return moves
    .map((m, ply) => ({ ply, weight: star[m.label] ?? (m.label === "theory" ? 0 : m.pointsLost) }))
    .filter((m) => m.weight >= 0.1)
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 5)
    .map((m) => m.ply)
    .sort((a, b) => a - b);
}

/**
 * Share of points White went on to score from an evaluation, fitted on 2,700 rapid games
 * rated 400 to 1300 (npm run fit). Null outside that range.
 */
export function scoreAtRating(cp: number, rating: number): number | null {
  if (rating < 400 || rating > 1300) return null;
  return 1 / (1 + Math.exp(-(1.1249e-3 + 1.2885e-6 * rating) * cp));
}
