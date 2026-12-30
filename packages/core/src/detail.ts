/** The long explanation of a move. Every sentence is read off the board or an engine line. */
import { Chess, type Move } from "chess.js";
import { quietNote, tactic } from "./explain.ts";
import { applyUci, whiteToMove, type Judgement } from "./judge.ts";
import { reasonFor } from "./reason.ts";
import { formatEval, type Evaluation } from "./review.ts";
import { bestCapture, forkTargets, NAME, passTurn, VALUE } from "./tactics.ts";

export interface Section {
  title: string;
  points: string[];
}

/** Half-moves of an engine line to talk through: more while pieces are still being traded. */
const STEPS = 4;
const MOST_STEPS = 10;

/** A piece that was loose, or attacked by something cheaper, and now is not. */
function escapes(before: string, move: Move): boolean {
  if (move.piece === "p" || move.piece === "k") return false;
  const other = move.color === "w" ? "b" : "w";
  const endangered = (chess: Chess, square: Move["from"]) => {
    const attackers = chess.attackers(square, other);
    if (!attackers.length) return false;
    return !chess.isAttacked(square, move.color) || attackers.some((a) => VALUE[chess.get(a)!.type] < VALUE[move.piece]);
  };
  return endangered(new Chess(before), move.from) && !endangered(new Chess(move.after), move.to);
}

/** What one move in a line does. `whose` owns the pieces on the receiving end. */
function note(before: string, move: Move, rest: string[], whose: string, ply: number, previous?: Move): string {
  const chess = new Chess(move.after);
  if (chess.isCheckmate()) return "is checkmate";
  const check = chess.inCheck() ? " with check" : "";
  if (move.captured) {
    if (previous?.captured && previous.to === move.to) return `takes back on ${move.to}${check}`;
    return `takes ${whose} ${NAME[move.captured]} on ${move.to}${check}`;
  }
  if (move.promotion) return `makes a new ${NAME[move.promotion]}${check}`;
  const does = tactic(before, move, rest, whose);
  if (does && does.kind !== "material") return `${does.text}${check}`;
  const fork = forkTargets(chess, move.to);
  if (fork.length) return `attacks ${whose} ${NAME[fork[0]!.type]} and ${NAME[fork[1]!.type]} at once`;
  if (check) return "gives check";
  const attacked = chess.board().flat()
    .filter((p) => p && p.color !== move.color && p.type !== "k" && VALUE[p.type] > VALUE[move.piece])
    .find((p) => chess.attackers(p!.square, move.color).includes(move.to));
  if (attacked) return `attacks ${whose} ${NAME[attacked.type]}`;
  if (escapes(before, move)) return `gets the ${NAME[move.piece]} out of danger`;
  const quiet = quietNote(move, ply);
  if (quiet && !quiet.startsWith("brings the queen")) return quiet;
  return move.piece === "p" ? `pushes a pawn to ${move.to}` : `moves the ${NAME[move.piece]} to ${move.to}`;
}

/** Winning chance of the side that moved, as a whole percentage. */
const chance = (e: Evaluation, white: boolean) => Math.round((white ? e.white : 1 - e.white) * 100);

/**
 * @param you Which colour the reader played, so pieces are "your" or "their".
 * @param ply Half-moves played before this one.
 * @param seconds Time taken over the move, when the game recorded it.
 */
export function explainInDetail(j: Judgement, you: "white" | "black", ply: number, seconds?: number | null): Section[] {
  const white = whiteToMove(j.fen);
  const yours = white === (you === "white");
  const who = (mover: boolean) => (mover === yours ? "You" : "They");
  const whose = (mover: boolean) => (mover === yours ? "your" : "their");
  const move = applyUci(new Chess(j.fen), j.played);
  const bestLine = j.lines[0]!;
  const bestMove = applyUci(new Chess(j.fen), j.best);
  const engineChoice = j.played === j.best;

  /**
   * Talk through a line that starts from `fen`. `first` says whether the mover starts it.
   * Also adds up the material, over exactly the moves described.
   */
  const walk = (fen: string, line: string[], first: boolean, at: number, previous?: Move) => {
    const chess = new Chess(fen);
    const points: string[] = [];
    // What the mover has gained so far, counting the move that led here.
    let net = !first && previous?.captured ? VALUE[previous.captured] : 0;
    let last = previous;
    for (const [i, uci] of line.slice(0, MOST_STEPS).entries()) {
      const before = chess.fen();
      let step: Move;
      try {
        step = applyUci(chess, uci);
      } catch {
        break;
      }
      // Past the usual length, only carry on to finish an exchange.
      if (i >= STEPS && !step.captured && !last?.captured && !chess.inCheck()) break;
      const mover = i % 2 === 0 ? first : !first;
      const value = (step.captured ? VALUE[step.captured] : 0) + (step.promotion ? VALUE[step.promotion] - 1 : 0);
      net += mover ? value : -value;
      points.push(`${who(mover)} play ${step.san}, which ${note(before, step, line.slice(i + 1), whose(!mover), at + i, last)}.`);
      last = step;
    }
    // A line that stops on a capture may be taken back next, so no total is given for it.
    if (!last?.captured) {
      const worth = `${Math.abs(net)} point${Math.abs(net) === 1 ? "" : "s"} of material`;
      points.push(net ? `Over these moves ${who(true).toLowerCase()} ${net > 0 ? "win" : "lose"} ${worth}.` : "Material stays level over these moves.");
    }
    return points;
  };

  const sections: Section[] = [];

  const before = chance(bestLine, white);
  const after = chance(j.after, white);
  const numbers = [
    engineChoice || before - after < 1
      ? `${who(true)} keep a ${after}% winning chance (${formatEval(j.after)}).`
      : `${whose(true) === "your" ? "Your" : "Their"} winning chance goes from ${before}% with ${bestMove.san} to ${after}% with ${move.san} (${formatEval(bestLine)} to ${formatEval(j.after)}).`,
  ];
  if (seconds != null) {
    const time = seconds < 10 ? `${seconds.toFixed(1)} seconds` : `${Math.round(seconds)} seconds`;
    const rushed = seconds < 5 && j.pointsLost > 0.05 ? " That was quick for a move that mattered." : "";
    numbers.push(`${who(true)} spent ${time} on it.${rushed}`);
  }
  sections.push({ title: "What it changed", points: numbers });

  // The board as the mover found it.
  const position: string[] = [];
  const idle = passTurn(j.fen);
  const loose = idle ? bestCapture(new Chess(idle)) : null;
  if (new Chess(j.fen).inCheck()) position.push(`${who(true)} were in check, so it had to be answered.`);
  else if (loose && loose.gain >= 1) position.push(`Before the move, ${whose(true)} ${NAME[loose.piece]} on ${loose.square} could be taken.`);
  const prize = bestCapture(new Chess(j.fen));
  if (prize && prize.gain >= 1) position.push(`${who(true)} could win the ${NAME[prize.piece]} on ${prize.square}.`);
  if (position.length) sections.push({ title: "Before the move", points: position });

  if (!engineChoice && j.reply?.length) {
    sections.push({
      title: `What happens after ${move.san}`,
      points: walk(move.after, j.reply, false, ply + 1, move),
    });
  }

  sections.push({
    title: engineChoice ? `Why ${move.san} works` : `Why ${bestMove.san} was stronger`,
    points: walk(j.fen, bestLine.moves, true, ply),
  });

  const others = j.lines.slice(1).filter((l) => l.moves[0] !== j.played).map((l) => {
    const other = applyUci(new Chess(j.fen), l.moves[0]!);
    const reason = reasonFor(j.fen, l);
    // The score is already given, so a reason that only repeats it is left out.
    return `${other.san} (${formatEval(l)})${reason.startsWith("It keeps") ? "" : `. ${reason}`}`;
  });
  if (others.length) sections.push({ title: "Other moves to consider", points: others });

  return sections;
}
