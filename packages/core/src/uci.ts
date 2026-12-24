import type { Score } from "./review.ts";

/** An engine line, scored for the side to move. */
export interface RawLine extends Score {
  moves: string[];
}

export interface EngineLine extends RawLine {
  multipv: number;
  depth: number;
  nodes: number;
}

export function parseInfo(text: string): EngineLine | null {
  if (!text.startsWith("info ") || / (lowerbound|upperbound)\b/.test(text)) return null;
  const score = / score (cp|mate) (-?\d+)/.exec(text);
  const pv = / pv (.+)$/.exec(text);
  if (!score || !pv) return null;
  const num = (key: string, fallback: number) => Number(new RegExp(` ${key} (\\d+)`).exec(text)?.[1] ?? fallback);
  return {
    multipv: num("multipv", 1),
    depth: num("depth", 0),
    cp: score[1] === "cp" ? Number(score[2]) : null,
    mate: score[1] === "mate" ? Number(score[2]) : null,
    moves: pv[1]!.trim().split(" "),
    nodes: num("nodes", 0),
  };
}
