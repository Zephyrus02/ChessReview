/** Board facts the labels and comments are built from. Everything here is checkable. */
import { Chess, type Color, type Move, type PieceSymbol, type Square } from "chess.js";

export const VALUE: Record<PieceSymbol, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
export const NAME: Record<PieceSymbol, string> = { p: "pawn", n: "knight", b: "bishop", r: "rook", q: "queen", k: "king" };

/** Material the side to move can win by trading on a square (static exchange). */
export function exchange(chess: Chess, square: Square): number {
  const target = chess.get(square);
  if (!target || target.type === "k") return 0;
  const captures = chess.moves({ verbose: true }).filter((m) => m.to === square && m.captured);
  if (!captures.length) return 0;
  const cheapest = captures.reduce((a, b) => (VALUE[b.piece] < VALUE[a.piece] ? b : a));
  const gained = VALUE[target.type];
  chess.move(cheapest);
  const reply = exchange(chess, square);
  chess.undo();
  return Math.max(0, gained - reply);
}

/** The most material the side to move can win right now, and where. */
export function bestCapture(chess: Chess): { square: Square; piece: PieceSymbol; gain: number } | null {
  let found: { square: Square; piece: PieceSymbol; gain: number } | null = null;
  for (const square of new Set(chess.moves({ verbose: true }).filter((m) => m.captured).map((m) => m.to))) {
    const piece = chess.get(square)?.type;
    const gain = exchange(chess, square);
    if (piece && gain > (found?.gain ?? 0)) found = { square, piece, gain };
  }
  return found;
}

/** The same position with the other side to move, or null when in check. */
export function passTurn(fen: string): string | null {
  if (new Chess(fen).inCheck()) return null;
  const parts = fen.split(" ");
  parts[1] = parts[1] === "w" ? "b" : "w";
  parts[3] = "-";
  return parts.join(" ");
}

/** True when a move newly offers a piece, worth more than whatever it took. */
export function isSacrifice(fen: string, uci: string): PieceSymbol | null {
  const chess = new Chess(fen);
  const idle = passTurn(fen);
  const threatenedBefore = idle ? bestCapture(new Chess(idle)) : null;
  const move = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  if (move.promotion) return null;
  const reply = bestCapture(chess);
  if (!reply || reply.piece === "p") return null;
  if (reply.gain - (move.captured ? VALUE[move.captured] : 0) < 2) return null;
  // A piece that was already lost, and simply stayed where it was, is not being offered.
  if (reply.square !== move.to && threatenedBefore?.square === reply.square) return null;
  return reply.piece;
}

interface Target {
  square: Square;
  type: PieceSymbol;
}

const squaresOf = (chess: Chess, color: Color): Target[] =>
  chess.board().flat().flatMap((p) => (p && p.color === color ? [{ square: p.square, type: p.type }] : []));

/** Two or more targets the piece on `from` attacks: the king, a bigger piece or a loose one. */
export function forkTargets(chess: Chess, from: Square): Target[] {
  const piece = chess.get(from);
  if (!piece) return [];
  const enemy: Color = piece.color === "w" ? "b" : "w";
  const targets = squaresOf(chess, enemy).filter(
    (t) =>
      chess.attackers(t.square, piece.color).includes(from) &&
      (t.type === "k" || VALUE[t.type] > VALUE[piece.type] || (t.type !== "p" && !chess.isAttacked(t.square, enemy))),
  );
  return targets.length >= 2 ? targets.sort((a, b) => VALUE[b.type] - VALUE[a.type]) : [];
}

const STEPS: Partial<Record<PieceSymbol, [number, number][]>> = {
  r: [[1, 0], [-1, 0], [0, 1], [0, -1]],
  b: [[1, 1], [1, -1], [-1, 1], [-1, -1]],
  q: [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]],
};

/** A pin (smaller piece in front) or skewer (bigger piece in front) made by the piece on `from`. */
export function lineTactic(chess: Chess, from: Square): { kind: "pin" | "skewer"; front: Target; back: Target } | null {
  const piece = chess.get(from);
  for (const [dx, dy] of (piece && STEPS[piece.type]) ?? []) {
    const seen: Target[] = [];
    for (let i = 1; seen.length < 2; i++) {
      const file = from.charCodeAt(0) - 97 + dx * i;
      const rank = Number(from[1]) - 1 + dy * i;
      if (file < 0 || file > 7 || rank < 0 || rank > 7) break;
      const square = `${"abcdefgh"[file]}${rank + 1}` as Square;
      const hit = chess.get(square);
      if (!hit) continue;
      if (hit.color === piece!.color) break;
      seen.push({ square, type: hit.type });
    }
    const [front, back] = seen;
    if (!front || !back || front.type === "p" || back.type === "p") continue;
    if (VALUE[back.type] > VALUE[front.type] && VALUE[back.type] >= 5) return { kind: "pin", front, back };
    if (VALUE[front.type] > VALUE[back.type] && VALUE[front.type] >= 9) return { kind: "skewer", front, back };
  }
  return null;
}

/** A piece newly attacked because the moving piece got out of its way. */
export function discoveredTarget(before: string, move: Move): Target | null {
  const was = new Chess(before);
  const now = new Chess(move.after);
  const enemy: Color = move.color === "w" ? "b" : "w";
  for (const t of squaresOf(now, enemy)) {
    if (t.type === "p" || t.square === move.to) continue;
    const fresh = now.attackers(t.square, move.color).find(
      (a) => a !== move.to && !was.attackers(t.square, move.color).includes(a),
    );
    if (fresh && (VALUE[t.type] >= 5 || !now.isAttacked(t.square, enemy))) return t;
  }
  return null;
}

/** Material the side making the first move nets over an engine line. */
export function lineBalance(fen: string, moves: string[]): number {
  const chess = new Chess(fen);
  let balance = 0;
  let counted = 0;
  for (const [i, uci] of moves.slice(0, 6).entries()) {
    try {
      const move = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
      const value = (move.captured ? VALUE[move.captured] : 0) + (move.promotion ? VALUE[move.promotion] - 1 : 0);
      balance += i % 2 === 0 ? value : -value;
    } catch {
      break;
    }
    // Only stop to count once the other side has had its chance to recapture.
    if (i % 2 === 1) counted = balance;
  }
  return counted;
}
