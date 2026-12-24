/** A user's side lines and drawings on one game, and the rules for editing them. */

/** Moves tried from the position after `from` half-moves of the game. */
export interface Variation {
  from: number;
  moves: string[];
}

export type ArrowKind = "mine" | "theirs";

export interface Drawing {
  arrows: { from: string; to: string; kind: ArrowKind }[];
  squares: string[];
}

/** Why a move was played, in the player's own words. */
export const NOTE_TAGS = [
  "Attacking something", "Defending", "Developing a piece", "Trading pieces", "Following a plan", "No real reason", "Rushing",
] as const;

export interface Note {
  tag: (typeof NOTE_TAGS)[number];
  text: string;
}

export interface Study {
  variations: Variation[];
  /** Keyed by position, without move counters. */
  drawings: Record<string, Drawing>;
  /** Keyed by the half-move number of the game move. */
  notes?: Record<string, Note>;
}

/** Where you are inside a side line: its index and how many of its moves are played. */
export interface Cursor {
  line: number;
  length: number;
}

export const positionId = (fen: string) => fen.split(" ").slice(0, 4).join(" ");

/**
 * Plays a move from the current spot. Existing lines are never overwritten:
 * branching partway through a line starts a new one.
 */
export function addMove(
  variations: Variation[], cursor: Cursor | null, ply: number, uci: string,
): { variations: Variation[]; cursor: Cursor } {
  const current = cursor ? variations[cursor.line]! : null;
  const from = current ? current.from : ply;
  const path = [...(current ? current.moves.slice(0, cursor!.length) : []), uci];
  const known = variations.findIndex((v) => v.from === from && path.every((m, i) => v.moves[i] === m));
  if (known >= 0) return { variations, cursor: { line: known, length: path.length } };
  if (current && cursor!.length === current.moves.length) {
    const next = variations.map((v, i) => (i === cursor!.line ? { from, moves: path } : v));
    return { variations: next, cursor: { line: cursor!.line, length: path.length } };
  }
  return { variations: [...variations, { from, moves: path }], cursor: { line: variations.length, length: path.length } };
}

/** Draws an arrow, or a square mark when both ends match. Drawing it again removes it. */
export function toggleMark(drawing: Drawing | undefined, from: string, to: string, kind: ArrowKind): Drawing {
  const { arrows = [], squares = [] } = drawing ?? {};
  if (from === to) {
    return { arrows, squares: squares.includes(from) ? squares.filter((s) => s !== from) : [...squares, from] };
  }
  const same = arrows.find((a) => a.from === from && a.to === to);
  const rest = arrows.filter((a) => a !== same);
  return { squares, arrows: same?.kind === kind ? rest : [...rest, { from, to, kind }] };
}

const SQUARE = /^[a-h][1-8]$/;
const UCI = /^[a-h][1-8][a-h][1-8][qrbn]?$/;

/** Checks data arriving from a browser. */
export function isStudy(value: unknown): value is Study {
  const s = value as Study | null;
  if (!s || !Array.isArray(s.variations) || typeof s.drawings !== "object" || !s.drawings) return false;
  const notes = Object.entries(s.notes ?? {});
  if (!notes.every(([ply, n]) => /^\d{1,4}$/.test(ply) && NOTE_TAGS.includes(n?.tag) && typeof n.text === "string" && n.text.length <= 500))
    return false;
  return (
    s.variations.every(
      (v) => Number.isInteger(v?.from) && v.from >= 0 && Array.isArray(v.moves) && v.moves.every((m) => UCI.test(m)),
    ) &&
    Object.values(s.drawings).every(
      (d) =>
        Array.isArray(d?.squares) && d.squares.every((q) => SQUARE.test(q)) && Array.isArray(d.arrows) &&
        d.arrows.every((a) => SQUARE.test(a?.from) && SQUARE.test(a.to) && (a.kind === "mine" || a.kind === "theirs")),
    )
  );
}
