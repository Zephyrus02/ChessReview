/** The last seven days against the seven before. */
import type { Period, Weekly } from "@chess/core";
import { summarise, type GameRow, type ReviewedGame } from "./insights.ts";

const WEEK = 7 * 86_400;
const mean = (values: number[]) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : null);

function period(games: GameRow[], reviewed: ReviewedGame[]): Period {
  const reviews = reviewed.filter((r) => games.some((g) => g.id === r.game.id));
  const mine = (r: ReviewedGame) => r.moves.filter((m) => (m.fen.split(" ")[1] === "w") === (r.game.color === "white"));
  const main = games.filter((g) => g.timeClass === games.at(-1)?.timeClass);
  return {
    games: games.length,
    score: mean(games.map((g) => (g.outcome === "win" ? 1 : g.outcome === "draw" ? 0.5 : 0))) ?? 0,
    ratingChange: main.length ? main.at(-1)!.userRating - main[0]!.userRating : 0,
    analysed: reviews.length,
    accuracy: mean(reviews.flatMap((r) => (r.game.color === "white" ? r.whiteAccuracy : r.blackAccuracy) ?? [])),
    errors: mean(reviews.map((r) => mine(r).filter((m) => m.label === "mistake" || m.label === "blunder").length)),
  };
}

/** @param games Every game, oldest first. @param now Seconds since 1970. */
export function weekly(games: GameRow[], reviewed: ReviewedGame[], now: number): Weekly {
  const between = (from: number, to: number) => games.filter((g) => g.endTime > from && g.endTime <= to);
  const thisWeek = between(now - WEEK, now);
  const week = period(thisWeek, reviewed);
  const before = period(between(now - 2 * WEEK, now - WEEK), reviewed);
  const better: string[] = [];
  const worse: string[] = [];
  const compare = (now_: number, then: number, enough: number, up: string, down: string) => {
    if (Math.abs(now_ - then) >= enough) (now_ > then ? better : worse).push(now_ > then ? up : down);
  };

  // A few games swing wildly, so only compare when both weeks have something behind them.
  if (week.games >= 5 && before.games >= 5) {
    const scores = `${Math.round(before.score * 100)}% to ${Math.round(week.score * 100)}%`;
    compare(week.score, before.score, 0.1, `Your score rose from ${scores}.`, `Your score fell from ${scores}.`);
  }
  if (week.analysed >= 3 && before.analysed >= 3) {
    const accuracy = `${before.accuracy!.toFixed(0)} to ${week.accuracy!.toFixed(0)}`;
    compare(week.accuracy!, before.accuracy!, 3, `Accuracy rose from ${accuracy}.`, `Accuracy fell from ${accuracy}.`);
    const errors = `${before.errors!.toFixed(1)} to ${week.errors!.toFixed(1)}`;
    compare(-week.errors!, -before.errors!, 0.5, `Mistakes and blunders per game fell from ${errors}.`, `Mistakes and blunders per game rose from ${errors}.`);
  }

  const month = between(now - 30 * 86_400, now);
  const recent = reviewed.filter((r) => month.some((g) => g.id === r.game.id));
  const finding = summarise(month, recent, 0).findings[0] ?? summarise(games, reviewed, 0).findings[0];
  return {
    week,
    before,
    unanalysed: thisWeek.length - week.analysed,
    better,
    worse,
    focus: finding ? { title: finding.title, detail: finding.detail } : null,
  };
}
