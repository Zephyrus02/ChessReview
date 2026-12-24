/** Turning engine scores into labels, accuracy and a short comment. */
export const LABELS = [
  "brilliant", "critical", "best", "excellent", "okay", "inaccuracy", "mistake", "blunder", "theory",
] as const;
export type Label = (typeof LABELS)[number];

/** Raise this when labelling rules change, so saved reviews can be redone. */
export const CLASSIFIER_VERSION = 2;

/** Exactly one of cp and mate is set. mate 0 means the side concerned is checkmated. */
export interface Score {
  cp: number | null;
  mate: number | null;
}

// Labels use Lichess's curve. Accuracy uses a steeper one, fitted so that it matches
// Chess.com's accuracy on 360 games it reviewed (npm run fit).
const SLOPE = 0.00368208;
export const ACCURACY_SLOPE = 0.0055;

/** Winning chance (0 to 1) for the side the score belongs to. */
export function expectedPoints({ cp, mate }: Score, slope = SLOPE): number {
  if (mate !== null) return mate > 0 ? 1 : 0;
  return 1 / (1 + Math.exp(-slope * cp!));
}

export function labelFor(pointsLost: number, isEngineChoice: boolean): Label {
  // Chess.com's published bands.
  if (isEngineChoice || pointsLost < 0.001) return "best";
  if (pointsLost <= 0.02) return "excellent";
  if (pointsLost <= 0.05) return "okay";
  if (pointsLost <= 0.1) return "inaccuracy";
  if (pointsLost <= 0.2) return "mistake";
  return "blunder";
}

/** Lichess's per-move accuracy, from the winning chance given up. */
export function moveAccuracy(pointsLost: number): number {
  const value = 103.1668 * Math.exp(-0.04354 * pointsLost * 100) - 3.1669;
  return Math.max(0, Math.min(100, value));
}

/** Average of the plain and harmonic means, so a few bad moves weigh more. */
export function gameAccuracy(moves: number[]): number | null {
  if (!moves.length) return null;
  const mean = moves.reduce((a, b) => a + b, 0) / moves.length;
  const harmonic = moves.length / moves.reduce((a, b) => a + 1 / Math.max(b, 1), 0);
  return (mean + harmonic) / 2;
}

/** An evaluation from White's side, ready to show. */
export interface Evaluation extends Score {
  /** White's winning chance, 0 to 1. */
  white: number;
}

export function formatEval(e: Evaluation): string {
  if (e.mate === 0) return e.white === 1 ? "1-0" : "0-1";
  if (e.mate !== null) return `${e.mate > 0 ? "+" : "-"}M${Math.abs(e.mate)}`;
  return `${e.cp! > 0 ? "+" : ""}${(e.cp! / 100).toFixed(2)}`;
}

export interface CommentInput {
  san: string;
  bestSan: string;
  label: Label;
  white: boolean;
  /** Before the move, assuming the best reply. */
  before: Evaluation;
  after: Evaluation;
}

/** A short comment built only from what the engine found. */
export function describeMove({ san, bestSan, label, white, before, after }: CommentInput): string {
  const mine = (e: Evaluation) => (white ? e.white : 1 - e.white);
  const mateFor = (e: Evaluation) => (e.mate === null || e.mate === 0 ? 0 : (e.mate > 0) === white ? 1 : -1);
  const standing = (points: number) =>
    points > 0.85 ? "winning" : points > 0.62 ? "better" : points >= 0.38 ? "level" : points >= 0.15 ? "worse" : "lost";

  if (after.mate === 0) return `${san} is checkmate.`;
  if (label === "theory") return `${san} is a known opening move.`;
  if (mateFor(after) === -1 && mateFor(before) !== -1) {
    return `${san} allows a forced mate in ${Math.abs(after.mate!)}. ${bestSan} avoided it.`;
  }
  if (mateFor(before) === 1 && mateFor(after) !== 1 && bestSan !== san) {
    return `${san} misses a forced mate, starting with ${bestSan}.`;
  }
  if (label === "best") return `${san} is the engine's first choice.`;
  if (label === "excellent") return `${san} is nearly as strong as ${bestSan}.`;

  const was = standing(mine(before));
  const now = standing(mine(after));
  const change = was === now ? `You are still ${now}, but with less to work with` : `The position goes from ${was} to ${now}`;
  return `${change} (${formatEval(before)} to ${formatEval(after)}). ${bestSan} was stronger.`;
}
