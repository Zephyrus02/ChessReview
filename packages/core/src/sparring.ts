/** An opponent that plays roughly like someone of a given rating. Not calibrated. */
import type { RawLine } from "./uci.ts";

const value = ({ cp, mate }: RawLine) => (mate === null ? cp! : mate > 0 ? 10_000 - mate : -10_000 - mate);

/**
 * Picks among the engine's candidates: good moves are likeliest, and the lower the rating the
 * more often a worse one gets through.
 */
export function pickMove(lines: RawLine[], rating: number, random = Math.random()): string {
  const spread = Math.max(30, Math.min(250, 300 - 0.2 * rating));
  const best = Math.max(...lines.map(value));
  const weights = lines.map((line) => Math.exp((value(line) - best) / spread));
  let left = random * weights.reduce((a, b) => a + b, 0);
  for (const [i, weight] of weights.entries()) {
    left -= weight;
    if (left <= 0) return lines[i]!.moves[0]!;
  }
  return lines[0]!.moves[0]!;
}
