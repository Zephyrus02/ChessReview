/** Which drills answer which weakness, and how a set is made up. */
import type { Finding } from "./insightTypes.ts";

/** solve: find the winning move. avoid: find a safe move. convert: turn an advantage into more. */
export type DrillKind = "solve" | "avoid" | "convert";

export interface Drill {
  kind: DrillKind;
  /** Lichess puzzle themes to draw from. */
  themes: string[];
  /** Seconds allowed, when the habit is about the clock. */
  seconds?: number;
}

const THEMES: Record<string, string[]> = {
  mate: ["mateIn1", "mateIn2", "backRankMate"],
  "free-piece": ["hangingPiece"],
  fork: ["fork"],
  pin: ["pin"],
  skewer: ["skewer"],
  discovered: ["discoveredAttack"],
  material: ["capturingDefender", "trappedPiece", "deflection"],
};

export function drillsFor(findingId: string): Drill[] {
  const [type, value] = findingId.split(":") as [string, string | undefined];
  if (type === "allowed") return [{ kind: "avoid", themes: THEMES[value!] ?? ["hangingPiece"] }];
  if (type === "missed") return [{ kind: "solve", themes: THEMES[value!] ?? ["hangingPiece"] }];
  if (type === "punish") return [{ kind: "solve", themes: ["hangingPiece", "fork", "crushing"] }];
  if (type === "convert") return [{ kind: "convert", themes: ["crushing"] }, { kind: "solve", themes: ["crushing"] }];
  if (type === "fast") return [{ kind: "avoid", themes: ["hangingPiece", "fork"] }];
  if (type === "time-pressure") return [{ kind: "solve", themes: ["hangingPiece", "fork", "mateIn1"], seconds: 20 }];
  if (type === "phase" && value === "Opening") return [{ kind: "avoid", themes: ["opening"] }];
  if (type === "phase") return [{ kind: "solve", themes: [value!.toLowerCase()] }, { kind: "avoid", themes: [value!.toLowerCase()] }];
  return [];
}

/** Used until enough games are analysed to know better. */
export const STARTER: Drill[] = [
  { kind: "avoid", themes: ["hangingPiece"] },
  { kind: "solve", themes: ["hangingPiece", "fork"] },
  { kind: "solve", themes: ["mateIn1", "mateIn2"] },
  { kind: "solve", themes: ["defensiveMove"] },
];

export interface Slot extends Drill {
  /** The finding that put it in the set. */
  reason: string | null;
}

/** Shares `size` places between the costliest findings, in proportion to what they cost. */
export function planSet(findings: Pick<Finding, "id" | "cost">[], size: number): Slot[] {
  const top = findings.filter((f) => drillsFor(f.id).length).slice(0, 4);
  const total = top.reduce((sum, f) => sum + f.cost, 0);
  const weighted = top.length
    ? top.map((f) => ({ drills: drillsFor(f.id), reason: f.id as string | null, share: total ? f.cost / total : 1 / top.length }))
    : STARTER.map((d) => ({ drills: [d], reason: null, share: 1 / STARTER.length }));
  const slots: Slot[] = [];
  const given = weighted.map(() => 0);
  while (slots.length < size) {
    // Whoever is furthest below their share goes next, which also mixes the order.
    let pick = 0;
    for (let i = 1; i < weighted.length; i++) {
      if (weighted[i]!.share * (slots.length + 1) - given[i]! > weighted[pick]!.share * (slots.length + 1) - given[pick]!) pick = i;
    }
    const { drills, reason } = weighted[pick]!;
    slots.push({ ...drills[given[pick]!++ % drills.length]!, reason });
  }
  return slots;
}

/** Days before a failed puzzle returns, then again after each success. Undefined: done with it. */
export const RETRY_DAYS = [1, 3, 7];

/** Elo step for one first attempt. */
export function ratingAfter(mine: number, puzzle: number, solved: boolean): number {
  const expected = 1 / (1 + 10 ** ((puzzle - mine) / 400));
  return Math.round(Math.max(400, Math.min(2000, mine + 32 * ((solved ? 1 : 0) - expected))));
}

export interface TrainingItem {
  id: string;
  kind: DrillKind;
  /** As published by Lichess: the position before the opponent's mistake, then the solution. */
  fen: string;
  moves: string[];
  rating: number;
  seconds: number | null;
  repeat: boolean;
  /** Why this was chosen. Shown only afterwards, so it does not give the answer away. */
  why: string | null;
}

export interface Weakness {
  id: string;
  title: string;
  detail: string;
  /** Times per analysed game, lately and before. Null without enough games to compare. */
  trend: { recent: number; earlier: number } | null;
}

export interface TrainingSet {
  /** False until the puzzle database has been built. */
  ready: boolean;
  rating: number;
  analysedGames: number;
  solved: number;
  tried: number;
  weaknesses: Weakness[];
  items: TrainingItem[];
}
