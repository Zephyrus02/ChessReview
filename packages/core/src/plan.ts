/** Checks a sequence of intended moves against the engine's best replies. */
import { Chess } from "chess.js";
import { applyUci, judgeMove, whiteToMove, type Judgement } from "./judge.ts";
import type { RawLine } from "./uci.ts";

export interface PlanMove {
  from: string;
  to: string;
}

export type Verdict = "works" | "only-if" | "fails" | "invalid";

export interface PlanResult {
  verdict: Verdict;
  /** The moves as tried, both sides, in order. */
  line: string[];
  notes: string[];
}

export const MAX_PLAN_MOVES = 5;
/** A planned move may give up this much winning chance and still count as playable. */
const TOLERANCE = 0.1;

type Search = (fen: string, only?: string) => Promise<RawLine[]>;

function legal(fen: string, move: PlanMove): string | null {
  const found = new Chess(fen).moves({ verbose: true }).filter((m) => m.from === move.from && m.to === move.to);
  if (!found.length) return null;
  return (found.find((m) => m.promotion === "q") ?? found[0]!).lan;
}

const play = (fen: string, uci: string) => {
  const chess = new Chess(fen);
  const move = applyUci(chess, uci);
  return { fen: chess.fen(), san: move.san, over: chess.isGameOver(), mate: chess.isCheckmate() };
};

/**
 * @param plan Your moves in order.
 * @param expected Replies you expect from the opponent, tried alongside the engine's.
 */
export async function checkPlan(fen: string, plan: PlanMove[], expected: PlanMove[], search: Search): Promise<PlanResult> {
  const result: PlanResult = { verdict: "works", line: [], notes: [] };
  const fail = (verdict: Verdict, note: string) => ({ ...result, verdict, notes: [...result.notes, note] });
  if (!plan.length) return fail("invalid", "Draw at least one arrow for your plan.");
  const piece = new Chess(fen).get(plan[0]!.from as never);
  if (!piece) return fail("invalid", "Your first arrow must start on one of your pieces.");
  const mineIsWhite = piece.color === "w";

  const san = (at: string, uci: string) => play(at, uci).san;
  let position = fen;
  let pending: Judgement | null = null;

  // The opponent may be on move before your plan starts.
  if (whiteToMove(position) !== mineIsWhite) {
    const reply = (await search(position))[0]!.moves[0]!;
    const next = play(position, reply);
    result.line.push(next.san);
    result.notes.push(`Your opponent moves first. The engine expects ${next.san}.`);
    position = next.fen;
  }

  const steps = plan.slice(0, MAX_PLAN_MOVES);
  for (const [i, wanted] of steps.entries()) {
    const uci = legal(position, wanted);
    if (!uci) return fail("fails", `Step ${i + 1}, ${wanted.from} to ${wanted.to}, is not a legal move here.`);
    const judged: Judgement = pending ?? (await judgeMove(position, uci, search));
    pending = null;
    const next = play(position, uci);
    result.line.push(next.san);
    if (judged.pointsLost > TOLERANCE) {
      const answer = (await search(position, uci))[0]!.moves[1];
      const refutation = answer ? ` They answer ${san(next.fen, answer)}.` : "";
      return fail("fails", `Step ${i + 1}, ${next.san}, loses too much.${refutation} ${san(position, judged.best)} is stronger.`);
    }
    position = next.fen;
    if (next.over) {
      if (next.mate) result.notes.push(`${next.san} is checkmate.`);
      else if (i < steps.length - 1) return fail("fails", `The game is drawn after ${next.san}.`);
      break;
    }
    if (i === steps.length - 1) break;

    // Try the opponent's three best replies, plus any you drew, against your next move.
    const replies = (await search(position)).map((l) => l.moves[0]!);
    const drawn = expected.map((m) => legal(position, m)).find(Boolean);
    if (drawn && !replies.includes(drawn)) replies.push(drawn);

    const outcomes: { reply: string; san: string; judged: Judgement | null }[] = [];
    for (const reply of replies) {
      const after = play(position, reply);
      const mine = after.over ? null : legal(after.fen, steps[i + 1]!);
      const check: Judgement | null = mine ? await judgeMove(after.fen, mine, search) : null;
      outcomes.push({ reply, san: after.san, judged: check && check.pointsLost <= TOLERANCE ? check : null });
    }
    const [best, ...others] = outcomes;
    let followed = best!;
    if (!best!.judged) {
      const helpful = others.find((o) => o.judged && o.reply === drawn) ?? others.find((o) => o.judged);
      if (!helpful) {
        // Name what goes wrong, not just that it does.
        const after = play(position, best!.reply);
        const next = legal(after.fen, steps[i + 1]!);
        if (!next) return fail("fails", `After ${best!.san}, your next move is no longer possible.`);
        const played = play(after.fen, next);
        const answer = (await search(after.fen, next))[0]!.moves[1];
        const punish = answer ? ` because of ${san(played.fen, answer)}` : "";
        return fail("fails", `After ${best!.san}, your next move ${played.san} no longer works${punish}.`);
      }
      result.verdict = "only-if";
      result.notes.push(`${best!.san} stops the plan. It only continues if they play ${helpful.san}.`);
      followed = helpful;
    } else {
      const spoiler = others.find((o) => !o.judged);
      if (spoiler) result.notes.push(`If they play ${spoiler.san} instead, think again before your next move.`);
    }
    result.line.push(followed.san);
    position = play(position, followed.reply).fen;
    pending = followed.judged;
  }

  if (plan.length > MAX_PLAN_MOVES) result.notes.push(`Only the first ${MAX_PLAN_MOVES} moves were checked.`);
  if (result.verdict === "works") result.notes.unshift("Each of your moves holds up against the replies tried.");
  return result;
}
