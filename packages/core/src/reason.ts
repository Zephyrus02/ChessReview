/** A one-line reason for a suggested move, read off the engine's own line. */
import { Chess } from "chess.js";
import { applyUci, whiteToMove, type StoredLine } from "./judge.ts";
import { formatEval } from "./review.ts";

import { NAME, VALUE } from "./tactics.ts";

export function reasonFor(fen: string, line: StoredLine): string {
  const chess = new Chess(fen);
  const white = whiteToMove(fen);
  let first;
  let balance = 0;
  // Count material over an even number of moves, so captures can be answered.
  for (const [i, uci] of line.moves.slice(0, 6).entries()) {
    let move;
    try {
      move = applyUci(chess, uci);
    } catch {
      break;
    }
    first ??= move;
    if (move.captured) balance += (i % 2 === 0 ? 1 : -1) * VALUE[move.captured]!;
  }
  if (!first) return "";
  if (first.san.endsWith("#")) return "It is checkmate.";
  if (line.mate !== null && (line.mate > 0) === white) return `It forces mate in ${Math.abs(line.mate)}.`;
  if (balance >= 2) return "It wins material in this line.";
  if (first.captured) return `It takes the ${NAME[first.captured]}.`;
  if (first.san.startsWith("O-O")) return "It gets the king to safety and brings a rook into play.";
  if (first.san.endsWith("+")) return "It gives check.";
  return `It keeps the evaluation at ${formatEval(line)}.`;
}
