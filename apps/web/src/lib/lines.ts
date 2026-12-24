import { Chess } from "chess.js";

/** Engine moves such as "g1f3" as readable notation. */
export function toSan(fen: string, moves: string[]): string[] {
  const chess = new Chess(fen);
  const out: string[] = [];
  for (const uci of moves) {
    try {
      out.push(chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }).san);
    } catch {
      break;
    }
  }
  return out;
}
