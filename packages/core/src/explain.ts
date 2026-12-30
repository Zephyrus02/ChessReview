/** The comment shown for a move: what happened, why, and what was better. */
import { Chess, type Move, type Square } from "chess.js";
import { applyUci, whiteToMove, type Judgement } from "./judge.ts";
import { describeMove } from "./review.ts";
import { bestCapture, discoveredTarget, forkTargets, isSacrifice, lineBalance, lineTactic, NAME } from "./tactics.ts";

export type TacticKind = "mate" | "free-piece" | "fork" | "pin" | "skewer" | "discovered" | "material";

interface Tactic {
  kind: TacticKind;
  text: string;
}

/** What a move does to the other side. `whose` owns the pieces on the receiving end. */
export function tactic(before: string, move: Move, line: string[], whose: string): Tactic | null {
  const chess = new Chess(move.after);
  if (chess.isCheckmate()) return { kind: "mate", text: "delivers checkmate" };
  const gains = lineBalance(before, [move.lan, ...line]) >= 2;
  if (move.captured) {
    const free = bestCapture(new Chess(before));
    if (free?.square === move.to && free.gain >= 2) {
      return { kind: "free-piece", text: `wins ${whose} ${NAME[free.piece]} on ${free.square}` };
    }
  }
  const fork = forkTargets(chess, move.to);
  if (fork.length && gains) return { kind: "fork", text: `forks ${whose} ${NAME[fork[0]!.type]} and ${NAME[fork[1]!.type]}` };
  const onLine = lineTactic(chess, move.to);
  if (onLine && gains) {
    return onLine.kind === "pin"
      ? { kind: "pin", text: `pins ${whose} ${NAME[onLine.front.type]} to the ${NAME[onLine.back.type]}` }
      : { kind: "skewer", text: `skewers ${whose} ${NAME[onLine.front.type]} and ${NAME[onLine.back.type]}` };
  }
  const hidden = discoveredTarget(before, move);
  if (hidden && gains) return { kind: "discovered", text: `uncovers an attack on ${whose} ${NAME[hidden.type]}` };
  return gains ? { kind: "material", text: "wins material" } : null;
}

export interface Motif {
  /** "allowed": the opponent can now do this. "missed": the mover could have. */
  role: "allowed" | "missed";
  kind: TacticKind;
}

/** The tactics behind a bad move. */
export function motifs(j: Judgement): Motif[] {
  if (!["inaccuracy", "mistake", "blunder"].includes(j.label)) return [];
  const white = whiteToMove(j.fen);
  const move = applyUci(new Chess(j.fen), j.played);
  const found: Motif[] = [];
  if (j.after.mate !== null && j.after.mate !== 0 && (j.after.mate > 0) !== white) {
    found.push({ role: "allowed", kind: "mate" });
  } else if (j.reply?.[0]) {
    const answer = applyUci(new Chess(move.after), j.reply[0]);
    const does = tactic(move.after, answer, j.reply.slice(1), "your");
    if (does) found.push({ role: "allowed", kind: does.kind });
  }
  const best = j.lines[0]!;
  if (best.mate !== null && (best.mate > 0) === white) found.push({ role: "missed", kind: "mate" });
  else {
    const does = tactic(j.fen, applyUci(new Chess(j.fen), j.best), best.moves.slice(1), "their");
    if (does) found.push({ role: "missed", kind: does.kind });
  }
  return found;
}

function isBackRankMate(fen: string, moves: string[]): boolean {
  const chess = new Chess(fen);
  let last: Move | null = null;
  for (const uci of moves) {
    try {
      last = applyUci(chess, uci);
    } catch {
      return false;
    }
  }
  if (!last || !chess.isCheckmate() || !["r", "q"].includes(last.piece)) return false;
  const king = chess.board().flat().find((p) => p?.type === "k" && p.color === chess.turn())!;
  const home = king.color === "w" ? "1" : "8";
  return king.square[1] === home && last.to[1] === home;
}

/** A plain positional remark for quiet moves. */
export function quietNote(move: Move, ply: number): string | null {
  if (move.san.startsWith("O-O")) return "gets the king to safety";
  const home = move.color === "w" ? "1" : "8";
  if (move.piece === "k" && move.from === `e${home}` && ply < 30) return "moves the king and gives up castling";
  if (move.piece === "q" && ply < 12 && !move.captured) return "brings the queen out early, where it can be chased";
  if ((move.piece === "n" || move.piece === "b") && move.from[1] === home && ply < 30) return `develops the ${NAME[move.piece]}`;
  if (move.piece === "p" && move.captured) {
    const file = move.to[0]!;
    const chess = new Chess(move.after);
    const pawns = [2, 3, 4, 5, 6, 7].filter((r) => {
      const p = chess.get(`${file}${r}` as Square);
      return p?.type === "p" && p.color === move.color;
    });
    if (pawns.length > 1) return "doubles the pawns";
  }
  return null;
}

const BAD = new Set(["okay", "inaccuracy", "mistake", "blunder"]);

/**
 * @param you Which colour the reader played, so pieces are "your" or "their".
 * @param ply Half-moves played before this one.
 */
export function explainMove(j: Judgement, you: "white" | "black", ply: number): string {
  const white = whiteToMove(j.fen);
  const mover = white === (you === "white") ? "your" : "their";
  const other = mover === "your" ? "their" : "your";
  const move = applyUci(new Chess(j.fen), j.played);
  const bestMove = applyUci(new Chess(j.fen), j.best);
  const reply = j.reply ?? [];
  const summary = describeMove({
    san: move.san, bestSan: bestMove.san, label: j.label, white, before: j.lines[0]!, after: j.after,
  });
  if (j.after.mate === 0 || j.label === "theory") return summary;

  if (j.label === "brilliant") {
    const piece = isSacrifice(j.fen, j.played);
    return `${move.san} offers ${mover} ${piece ? NAME[piece] : "piece"}, and the engine says it is sound.`;
  }
  if (j.label === "critical") return `${move.san} was the only good move. Anything else gives away much of the position.`;

  if (!BAD.has(j.label)) {
    const does = tactic(j.fen, move, reply, other) ?? quietNote(move, ply);
    const also = typeof does === "string" ? does : does?.text;
    return also ? `${summary.replace(/\.$/, "")}: it ${also}.` : summary;
  }

  // What went wrong.
  const problems: string[] = [];
  const mated = j.after.mate !== null && (j.after.mate > 0) !== white;
  if (mated) {
    problems.push(isBackRankMate(move.after, reply) ? `${move.san} leaves the back rank weak and allows mate.` : `${move.san} allows a forced mate.`);
  } else if (reply[0]) {
    const answer = applyUci(new Chess(move.after), reply[0]);
    const does = tactic(move.after, answer, reply.slice(1), mover);
    if (does) problems.push(`After ${move.san}, ${answer.san} ${does.text}.`);
  }
  // What was missed.
  const bestLine = j.lines[0]!;
  if (bestLine.mate !== null && (bestLine.mate > 0) === white) {
    problems.push(`${bestMove.san} would have forced mate.`);
  } else {
    const does = tactic(j.fen, bestMove, bestLine.moves.slice(1), other);
    if (does) problems.push(`${mover === "your" ? "You" : "They"} missed ${bestMove.san}, which ${does.text}.`);
  }
  if (problems.length) return problems.join(" ");

  const note = quietNote(move, ply);
  // Castling and developing are not what went wrong, so only mention real drawbacks.
  return note && !/^(gets|develops)/.test(note) ? `${move.san} ${note}. ${summary}` : summary;
}
