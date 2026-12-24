import { motifs, NOTE_TAGS, openingFamily, VALUE, type Note, type Finding, type Group, type Insights, type Judgement, type Motif, type Rate } from "@chess/core";
import { asc, eq } from "drizzle-orm";
import type { Db } from "../db/index.ts";
import { analysis, game, move, study } from "../db/schema.ts";

export type GameRow = typeof game.$inferSelect;
export interface ReviewedGame {
  game: GameRow;
  whiteAccuracy: number | null;
  blackAccuracy: number | null;
  moves: (Judgement & { ply: number; motifs?: Motif[] | null })[];
  notes?: Record<string, Note>;
}

/** A pattern is only reported with this much behind it. */
const MIN_GAMES = 5;
const POINTS = { win: 1, draw: 0.5, loss: 0 };
const isError = (label: string) => label === "mistake" || label === "blunder";

const tally = (rows: GameRow[]) => ({
  games: rows.length,
  score: rows.length ? rows.reduce((s, g) => s + POINTS[g.outcome], 0) / rows.length : 0,
});

function groups(all: GameRow[], reviews: Map<number, ReviewedGame>, key: (g: GameRow) => string | null): Group[] {
  const by = new Map<string, GameRow[]>();
  for (const g of all) {
    const name = key(g);
    if (name) by.set(name, [...(by.get(name) ?? []), g]);
  }
  return [...by].map(([name, rows]) => {
    const scores = rows.flatMap((g) => {
      const r = reviews.get(g.id);
      const value = g.color === "white" ? r?.whiteAccuracy : r?.blackAccuracy;
      return value == null ? [] : [value];
    });
    return {
      name, ...tally(rows), analysed: scores.length,
      accuracy: scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : null,
    };
  }).sort((a, b) => b.games - a.games);
}

/** Seconds left on the clock after each ply. */
const clocksOf = (pgn: string) =>
  [...pgn.matchAll(/\[%clk (\d+):(\d+):(\d+(?:\.\d+)?)\]/g)].map((m) => Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]));

const sansOf = (pgn: string) =>
  (pgn.split("\n\n")[1] ?? "").replace(/\{[^}]*\}/g, "").split(/\s+/).filter((t) => /^[a-hKQRBNO]/.test(t));

function phaseOf(fen: string, ply: number): string {
  if (ply < 20) return "Opening";
  const board = fen.split(" ")[0]!;
  const pieces = (chars: string) => [...board].filter((c) => chars.includes(c)).reduce((s, c) => s + VALUE[c.toLowerCase() as "n"], 0);
  return pieces("NBRQ") <= 13 && pieces("nbrq") <= 13 ? "Endgame" : "Middlegame";
}

function rates(names: string[], counts: Map<string, [number, number]>): Rate[] {
  return names.map((name) => {
    const [moves, errors] = counts.get(name) ?? [0, 0];
    return { name, moves, errors: moves ? errors / moves : 0 };
  });
}

const count = (map: Map<string, [number, number]>, key: string, error: boolean) => {
  const entry = map.get(key) ?? [0, 0];
  map.set(key, [entry[0] + 1, entry[1] + (error ? 1 : 0)]);
};

const KIND: Record<string, string> = {
  mate: "checkmate", "free-piece": "a free piece", fork: "a fork", pin: "a pin", skewer: "a skewer",
  discovered: "a discovered attack", material: "a way to win material",
};

/** Counts how often something happened, what it cost and where to see it. */
class Pattern {
  games = new Set<number>();
  times = 0;
  cost = 0;
  examples: { gameId: number; ply: number }[] = [];
  add(gameId: number, ply: number, cost: number) {
    this.times++;
    this.cost += cost;
    this.games.add(gameId);
    if (this.examples.length < 3 && !this.examples.some((e) => e.gameId === gameId)) this.examples.push({ gameId, ply });
  }
}

/**
 * @param games Every game, oldest first.
 * @param tz Minutes to add to UTC for the reader's local time.
 */
export function summarise(games: GameRow[], reviewed: ReviewedGame[], tz: number): Insights {
  const reviews = new Map(reviewed.map((r) => [r.game.id, r]));
  const phase = new Map<string, [number, number]>();
  const spent = new Map<string, [number, number]>();
  const left = new Map<string, [number, number]>();
  const patterns = new Map<string, Pattern>();
  const pattern = (id: string) => patterns.get(id) ?? patterns.set(id, new Pattern()).get(id)!;
  const converting = { games: 0, won: 0 };
  const saving = { games: 0, saved: 0 };
  const punishing = { chances: 0, taken: 0 };

  for (const { game: g, moves } of reviewed) {
    const white = g.color === "white";
    const clocks = clocksOf(g.pgn);
    const base = /^(\d+)(?:\+(\d+))?$/.exec(g.timeControl);
    let winning = false;
    let lost = false;
    for (const m of moves) {
      const mine = white ? m.after.white : 1 - m.after.white;
      if (mine >= 0.85) winning = true;
      if (mine <= 0.15) lost = true;
      if ((m.fen.split(" ")[1] === "w") !== white || m.label === "theory") continue;

      const error = isError(m.label);
      const where = phaseOf(m.fen, m.ply);
      count(phase, where, error);
      if (error) pattern(`phase:${where}`).add(g.id, m.ply, m.pointsLost);

      const after = clocks[m.ply];
      const before = m.ply >= 2 ? clocks[m.ply - 2] : base ? Number(base[1]) : undefined;
      if (base && after !== undefined && before !== undefined) {
        const took = Math.max(0, before - after + Number(base[2] ?? 0));
        const bucket = took < 3 ? "Under 3 s" : took < 10 ? "3 to 10 s" : took < 30 ? "10 to 30 s" : "Over 30 s";
        count(spent, bucket, error);
        if (error && took < 3) pattern("fast").add(g.id, m.ply, m.pointsLost);
        const share = before / Number(base[1]);
        const clock = share < 0.1 ? "Under a tenth" : share < 0.33 ? "A tenth to a third" : "More than a third";
        count(left, clock, error);
        if (error && share < 0.1) pattern("time-pressure").add(g.id, m.ply, m.pointsLost);
      }
      for (const motif of m.motifs ?? motifs(m)) pattern(`${motif.role}:${motif.kind}`).add(g.id, m.ply, m.pointsLost);

      const previous = moves[m.ply - 1];
      if (previous && isError(previous.label)) {
        punishing.chances++;
        if (m.pointsLost <= 0.05) punishing.taken++;
        else pattern("punish").add(g.id, m.ply, m.pointsLost);
      }
    }
    if (winning) {
      converting.games++;
      if (g.outcome === "win") converting.won++;
      else pattern("convert").add(g.id, moves.findIndex((m) => (white ? m.after.white : 1 - m.after.white) >= 0.85), POINTS.win - POINTS[g.outcome]);
    }
    if (lost) {
      saving.games++;
      if (g.outcome !== "loss") saving.saved++;
    }
  }

  const n = reviewed.length;
  const totalMoves = [...phase.values()].reduce((s, [m]) => s + m, 0);
  const overall = totalMoves ? [...phase.values()].reduce((s, [, e]) => s + e, 0) / totalMoves : 0;
  const percent = (x: number) => `${Math.round(x * 100)}%`;
  const worse = (map: Map<string, [number, number]>, key: string) => {
    const [moves, errors] = map.get(key) ?? [0, 0];
    return moves >= 30 && errors / moves >= overall * 1.3 ? errors / moves : null;
  };

  const findings: Finding[] = [];
  for (const [id, p] of patterns) {
    if (p.games.size < MIN_GAMES) continue;
    const [type, value] = id.split(":") as [string, string | undefined];
    let text: [string, string] | null = null;
    if (type === "allowed") text = [`You allow ${KIND[value!]}`, `It happened ${p.times} times in ${p.games.size} of ${n} games.`];
    if (type === "missed") text = [`You miss ${KIND[value!]}`, `It happened ${p.times} times in ${p.games.size} of ${n} games.`];
    if (type === "phase") {
      const rate = worse(phase, value!);
      if (rate !== null) text = [`Your ${value!.toLowerCase()} play is the weak spot`, `${percent(rate)} of your moves there are mistakes or blunders, against ${percent(overall)} overall.`];
    }
    if (type === "fast") {
      const rate = worse(spent, "Under 3 s");
      if (rate !== null) text = ["You go wrong when you move instantly", `${percent(rate)} of moves made in under 3 seconds are mistakes or blunders, against ${percent(overall)} overall.`];
    }
    if (type === "time-pressure") {
      const rate = worse(left, "Under a tenth");
      if (rate !== null) text = ["Time trouble costs you", `With under a tenth of your time left, ${percent(rate)} of moves are mistakes or blunders, against ${percent(overall)} overall.`];
    }
    if (type === "convert" && converting.won / converting.games < 0.8)
      text = ["Winning positions slip away", `You were clearly winning in ${converting.games} games and won ${converting.won} of them.`];
    if (type === "punish" && punishing.taken / punishing.chances < 0.6)
      text = ["Opponents' mistakes go unpunished", `After their mistakes you found a strong reply ${punishing.taken} times out of ${punishing.chances}.`];
    if (text) findings.push({ id, title: text[0], detail: text[1], games: p.games.size, cost: p.cost / n, examples: p.examples });
  }
  findings.sort((a, b) => b.cost - a.cost);

  // How results depend on what came just before, and on the hour.
  const after = new Map<string, GameRow[]>();
  const hours = new Map<string, GameRow[]>();
  const put = (map: Map<string, GameRow[]>, key: string, g: GameRow) => map.set(key, [...(map.get(key) ?? []), g]);
  for (const [i, g] of games.entries()) {
    const previous = games[i - 1];
    if (previous && g.endTime - previous.endTime < 3600) put(after, previous.outcome === "win" ? "Right after a win" : previous.outcome === "loss" ? "Right after a loss" : "Right after a draw", g);
    const hour = new Date((g.endTime + tz * 60) * 1000).getUTCHours();
    put(hours, hour < 6 ? "Night (0 to 6)" : hour < 12 ? "Morning (6 to 12)" : hour < 18 ? "Afternoon (12 to 18)" : "Evening (18 to 24)", g);
  }
  const named = (map: Map<string, GameRow[]>, order: string[]) =>
    order.filter((name) => map.has(name)).map((name) => ({ name, ...tally(map.get(name)!) }));

  const style: string[] = [];
  if (games.length >= 20) {
    let castled = 0;
    let queenless = 0;
    let length = 0;
    for (const g of games) {
      const sans = sansOf(g.pgn);
      const mine = sans.filter((_, i) => (i % 2 === 0) === (g.color === "white"));
      if (mine.some((s) => s.startsWith("O-O"))) castled++;
      if (sans.slice(0, 40).filter((s) => /^Qx|x.*=Q/.test(s)).length >= 1) queenless++;
      length += Math.ceil(sans.length / 2);
    }
    style.push(`You castle in ${percent(castled / games.length)} of your games.`);
    style.push(`Your games last ${Math.round(length / games.length)} moves on average.`);
    style.push(`A queen captures something in the first 20 moves in ${percent(queenless / games.length)} of them.`);
  }

  const reasons = new Map<string, [number, number]>();
  for (const { moves, notes } of reviewed) {
    for (const [ply, note] of Object.entries(notes ?? {})) {
      const noted = moves[Number(ply)];
      if (noted) count(reasons, note.tag, isError(noted.label));
    }
  }
  const lost = games.filter((g) => g.outcome === "loss");
  const losses = [...new Set(lost.map((g) => g.termination))]
    .map((name) => ({ name, games: lost.filter((g) => g.termination === name).length }))
    .sort((a, b) => b.games - a.games);

  const tactics = [...patterns].flatMap(([id, p]) => {
    const [role, kind] = id.split(":");
    return role === "allowed" || role === "missed" ? [{ role: role as "allowed" | "missed", kind: kind!, count: p.times, games: p.games.size }] : [];
  }).sort((a, b) => b.count - a.count);

  return {
    totalGames: games.length,
    analysedGames: n,
    findings,
    accuracy: reviewed.flatMap((r) => {
      const value = r.game.color === "white" ? r.whiteAccuracy : r.blackAccuracy;
      return value == null ? [] : [[r.game.endTime, Math.round(value)] as [number, number]];
    }).sort((a, b) => a[0] - b[0]),
    openings: (["white", "black"] as const).flatMap((color) =>
      groups(games.filter((g) => g.color === color), reviews, (g) => g.opening && openingFamily(g.opening))
        .slice(0, 6).map((o) => ({ ...o, color })),
    ),
    colors: groups(games, reviews, (g) => (g.color === "white" ? "White" : "Black")),
    timeClasses: groups(games, reviews, (g) => g.timeClass),
    phases: rates(["Opening", "Middlegame", "Endgame"], phase),
    timeSpent: rates(["Under 3 s", "3 to 10 s", "10 to 30 s", "Over 30 s"], spent),
    clockLeft: rates(["More than a third", "A tenth to a third", "Under a tenth"], left),
    tactics,
    converting,
    saving,
    punishing,
    afterResult: named(after, ["Right after a win", "Right after a draw", "Right after a loss"]),
    timeOfDay: named(hours, ["Morning (6 to 12)", "Afternoon (12 to 18)", "Evening (18 to 24)", "Night (0 to 6)"]),
    style,
    reasons: rates([...NOTE_TAGS], reasons).filter((r) => r.moves > 0),
    losses,
  };
}

export function loadGames(db: Db, accountId: number): { games: GameRow[]; reviewed: ReviewedGame[] } {
  const games = db.select().from(game).where(eq(game.accountId, accountId)).orderBy(asc(game.endTime)).all();
  const byId = new Map(games.map((g) => [g.id, g]));
  const reviewed = new Map<number, ReviewedGame>();
  const rows = db.select().from(move)
    .innerJoin(analysis, eq(move.analysisId, analysis.id))
    .innerJoin(game, eq(analysis.gameId, game.id))
    .where(eq(game.accountId, accountId)).orderBy(asc(move.ply)).all();
  for (const row of rows) {
    const { gameId, whiteAccuracy, blackAccuracy } = row.analysis;
    const entry = reviewed.get(gameId) ?? { game: byId.get(gameId)!, whiteAccuracy, blackAccuracy, moves: [] };
    entry.moves.push(row.move);
    reviewed.set(gameId, entry);
  }
  const studies = db.select().from(study).innerJoin(game, eq(study.gameId, game.id)).where(eq(game.accountId, accountId)).all();
  for (const row of studies) {
    const entry = reviewed.get(row.study.gameId);
    if (entry) entry.notes = row.study.data.notes;
  }
  return { games, reviewed: [...reviewed.values()].sort((a, b) => a.game.endTime - b.game.endTime) };
}

export function insights(db: Db, accountId: number, tz: number): Insights {
  const { games, reviewed } = loadGames(db, accountId);
  return summarise(games, reviewed, tz);
}
