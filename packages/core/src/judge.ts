/** Labels one move. The saved review and the browser engine both use this. */
import { Chess } from "chess.js";
import { ACCURACY_SLOPE, expectedPoints, labelFor, moveAccuracy, type Evaluation, type Label, type Score } from "./review.ts";
import { bestCapture, isSacrifice } from "./tactics.ts";
import type { RawLine } from "./uci.ts";

/** An engine line, scored from White's side. */
export interface StoredLine extends Evaluation {
  moves: string[];
}

export interface Judgement {
  fen: string;
  played: string;
  best: string;
  lines: StoredLine[];
  after: Evaluation;
  pointsLost: number;
  accuracy: number;
  label: Label;
  /** The engine's continuation after the move played. Missing on old saved reviews. */
  reply?: string[] | null;
}

export const whiteToMove = (fen: string) => fen.split(" ")[1] === "w";

/** Re-express a score given for the side to move as White's. */
export function forWhite(score: Score, white: boolean): Evaluation {
  const points = expectedPoints(score);
  const flip = (n: number | null) => (n === null || n === 0 ? n : white ? n : -n);
  return { cp: flip(score.cp), mate: flip(score.mate), white: white ? points : 1 - points };
}

export const storedLines = (lines: RawLine[], fen: string): StoredLine[] =>
  lines.map((l) => ({ ...forWhite(l, whiteToMove(fen)), moves: l.moves }));

/** Engine notation for a move, for example "e7e8q". */
export function applyUci(chess: Chess, uci: string) {
  return chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
}

export interface JudgeOptions {
  theory?: boolean;
  /** The move before this one, to recognise recaptures. */
  previous?: string;
}

/** The only good move: every alternative gives up much more, and it is not obvious. */
function isCritical(fen: string, uci: string, lines: RawLine[], previous?: string): boolean {
  const [best, second] = lines;
  if (!second || best!.moves[0] !== uci) return false;
  const top = expectedPoints(best!);
  const next = expectedPoints(second);
  if (top - next < 0.1 || top < 0.4 || next > 0.65) return false;
  const chess = new Chess(fen);
  const free = bestCapture(chess);
  const move = applyUci(chess, uci);
  const recapture = !!move.captured && previous?.slice(2, 4) === move.to;
  const obvious = !!move.captured && free?.square === move.to && free.gain >= 2;
  return !recapture && !obvious;
}

/** A sound sacrifice that was not simply one of many ways to win. */
function isBrilliant(fen: string, uci: string, lines: RawLine[], mine: number, pointsLost: number): boolean {
  if (pointsLost > 0.02 || mine < 0.45) return false;
  const other = lines.find((l) => l.moves[0] !== uci);
  if (!other || expectedPoints(other) > 0.9) return false;
  return isSacrifice(fen, uci) !== null;
}

/**
 * @param search Lines for the side to move. With `only`, just that move is searched.
 */
export async function judgeMove(
  fen: string,
  uci: string,
  search: (fen: string, only?: string) => Promise<RawLine[]>,
  { theory = false, previous }: JudgeOptions = {},
): Promise<Judgement> {
  const lines = await search(fen);
  const best = lines[0]!;
  const after = new Chess(fen);
  applyUci(after, uci);
  const delivered = after.isCheckmate();
  const playedLine = delivered ? null : lines.find((l) => l.moves[0] === uci) ?? (await search(fen, uci))[0]!;

  const playedPoints = playedLine ? expectedPoints(playedLine) : 1;
  const pointsLost = Math.max(0, expectedPoints(best) - playedPoints);
  const label = theory ? "theory"
    : isBrilliant(fen, uci, lines, playedPoints, pointsLost) ? "brilliant"
    : !delivered && isCritical(fen, uci, lines, previous) ? "critical"
    : labelFor(pointsLost, delivered || best.moves[0] === uci);
  const white = whiteToMove(fen);
  const lost = Math.max(0, expectedPoints(best, ACCURACY_SLOPE) - (playedLine ? expectedPoints(playedLine, ACCURACY_SLOPE) : 1));
  return {
    fen,
    played: uci,
    best: best.moves[0]!,
    lines: storedLines(lines, fen),
    after: playedLine ? forWhite(playedLine, white) : { cp: null, mate: 0, white: white ? 1 : 0 },
    pointsLost,
    accuracy: theory || delivered || best.moves[0] === uci ? 100 : moveAccuracy(lost),
    label,
    reply: playedLine ? playedLine.moves.slice(1) : [],
  };
}
