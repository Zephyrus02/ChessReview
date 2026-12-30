/**
 * Fits "winning chance" to real results by rating, and checks accuracy scores against
 * Chess.com's, and fits the game rating. Run after `npm run collect`.  Usage: npm run fit
 */
import { gameAccuracy, moveAccuracy } from "@chess/core";
import { Chess } from "chess.js";
import { readFileSync } from "node:fs";
import { cpus } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Engine } from "../engine/uci.ts";

const DEPTH = 10;
const PER_GAME = 8;
const REVIEWED_GAMES = 360;
const FILE = resolve(fileURLToPath(import.meta.url), "../../../../../data/calibration/games.jsonl");

interface Game {
  band: number;
  sample: "random" | "reviewed";
  moves: string;
  whiteResult: string;
  blackResult: string;
  whiteRating: number;
  blackRating: number;
  accuracies: { white: number; black: number } | null;
}

// A fixed seed, so a rerun picks the same positions.
let seed = 42;
const random = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);

const games: Game[] = readFileSync(FILE, "utf8").trim().split("\n").map((l) => JSON.parse(l));
const fens = (g: Game) => {
  const chess = new Chess();
  try {
    chess.loadPgn(g.moves);
  } catch {
    return [];
  }
  return chess.history({ verbose: true }).map((m) => m.after);
};

const engines = await Promise.all(
  Array.from({ length: Math.max(1, cpus().length - 2) }, async () => {
    const engine = new Engine(process.env.STOCKFISH_PATH ?? "stockfish");
    await engine.init({ Threads: 1, Hash: 16 });
    return engine;
  }),
);

/** Score from White's side, with mates as very large values. */
async function evaluate(positions: string[]): Promise<number[]> {
  const out = new Array<number>(positions.length);
  let next = 0;
  await Promise.all(engines.map(async (engine) => {
    while (next < positions.length) {
      const i = next++;
      const fen = positions[i]!;
      const sign = fen.split(" ")[1] === "w" ? 1 : -1;
      const chess = new Chess(fen);
      if (chess.isCheckmate()) out[i] = -sign * 100_000;
      else if (chess.isDraw() || chess.isStalemate()) out[i] = 0;
      else {
        const [line] = await engine.analyse(fen, DEPTH);
        out[i] = sign * (line!.mate !== null ? Math.sign(line!.mate) * 100_000 : line!.cp!);
      }
    }
  }));
  return out;
}

// 1. Winning chance by rating, from randomly sampled games.
const DRAWS = new Set(["agreed", "repetition", "stalemate", "insufficient", "50move", "timevsinsufficient"]);
const points: { band: number; cp: number; result: number; test: boolean }[] = [];
{
  const wanted: { fen: string; band: number; result: number; test: boolean }[] = [];
  for (const [index, game] of games.filter((g) => g.sample === "random").entries()) {
    const result = game.whiteResult === "win" ? 1 : DRAWS.has(game.whiteResult) ? 0.5 : 0;
    const positions = fens(game).slice(8, -1);
    for (let k = 0; k < PER_GAME && positions.length; k++) {
      const [fen] = positions.splice(Math.floor(random() * positions.length), 1);
      wanted.push({ fen: fen!, band: game.band, result, test: index % 5 === 0 });
    }
  }
  console.log("evaluating", wanted.length, "positions from random games");
  const scores = await evaluate(wanted.map((w) => w.fen));
  wanted.forEach((w, i) => Math.abs(scores[i]!) < 50_000 && points.push({ ...w, cp: scores[i]! }));
}

const win = (cp: number, k: number) => 1 / (1 + Math.exp(-k * cp));
const loss = (set: typeof points, k: number) =>
  -set.reduce((sum, p) => {
    const q = Math.min(1 - 1e-9, Math.max(1e-9, win(p.cp, k)));
    return sum + p.result * Math.log(q) + (1 - p.result) * Math.log(1 - q);
  }, 0) / set.length;

function best(f: (k: number) => number, low: number, high: number): number {
  for (let i = 0; i < 60; i++) {
    const a = low + (high - low) / 3;
    const b = high - (high - low) / 3;
    if (f(a) < f(b)) high = b;
    else low = a;
  }
  return (low + high) / 2;
}

console.log("band  positions  slope     won at +1  +3    +5     test loss: fitted / fixed");
const fitted: [number, number][] = [];
for (const band of [...new Set(points.map((p) => p.band))].sort((a, b) => a - b)) {
  const set = points.filter((p) => p.band === band);
  const k = best((x) => loss(set.filter((p) => !p.test), x), 0.0001, 0.01);
  fitted.push([band + 50, k]);
  const test = set.filter((p) => p.test);
  const pct = (cp: number) => (win(cp, k) * 100).toFixed(0) + "%";
  console.log(band, String(set.length).padStart(9), k.toFixed(5).padStart(9), pct(100).padStart(8), pct(300).padStart(6), pct(500).padStart(5),
    "  ", loss(test, k).toFixed(4), "/", loss(test, 0.00368208).toFixed(4));
}
const meanX = fitted.reduce((s, [x]) => s + x, 0) / fitted.length;
const meanY = fitted.reduce((s, [, y]) => s + y, 0) / fitted.length;
const rise = fitted.reduce((s, [x, y]) => s + (x - meanX) * (y - meanY), 0) / fitted.reduce((s, [x]) => s + (x - meanX) ** 2, 0);
console.log(`straight line: slope = ${(meanY - rise * meanX).toExponential(4)} + ${rise.toExponential(4)} * rating`);

// 2. Our accuracy against Chess.com's on games it has reviewed, for several curves.
const reviewed = games.filter((g) => g.accuracies).filter((_, i) => i % 9 === 0).slice(0, REVIEWED_GAMES);
const all = reviewed.map((g) => ["rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", ...fens(g)]);
console.log("evaluating", all.reduce((n, g) => n + g.length, 0), "positions from reviewed games");
const flat = await evaluate(all.flat());
engines.forEach((e) => e.quit());

let offset = 0;
const scores = all.map((g) => flat.slice(offset, (offset += g.length)));
console.log("curve slope   mean error   mean ours - theirs");
for (const k of [0.0015, 0.002, 0.0025, 0.003, 0.00368208, 0.0045, 0.0055, 0.007]) {
  let error = 0;
  let bias = 0;
  let n = 0;
  reviewed.forEach((game, g) => {
    for (const white of [true, false]) {
      const moves: number[] = [];
      for (let i = 0; i + 1 < scores[g]!.length; i++) {
        if ((i % 2 === 0) !== white) continue;
        const sign = white ? 1 : -1;
        moves.push(moveAccuracy(Math.max(0, win(sign * scores[g]![i]!, k) - win(sign * scores[g]![i + 1]!, k))));
      }
      const ours = gameAccuracy(moves);
      const theirs = game.accuracies![white ? "white" : "black"];
      if (ours === null) continue;
      error += Math.abs(ours - theirs);
      bias += ours - theirs;
      n++;
    }
  });
  console.log(k.toFixed(5), (error / n).toFixed(2).padStart(12), (bias / n).toFixed(2).padStart(15));
}

// 3. Game rating: the accuracy that is usual at each rating, and how many rating points
// one point of accuracy is worth (the ratio of the two spreads).
const sides = games
  .filter((g) => g.accuracies && (g.moves.match(/\d+\. /g)?.length ?? 0) >= 10)
  .flatMap((g) => [[g.whiteRating, g.accuracies!.white], [g.blackRating, g.accuracies!.black]] as const);
const average = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;
const ratings = sides.map(([r]) => r);
const found = sides.map(([, a]) => a);
const [r0, a0] = [average(ratings), average(found)];
const ratingVariance = average(ratings.map((r) => (r - r0) ** 2));
const gain = average(sides.map(([r, a]) => (r - r0) * (a - a0))) / ratingVariance;
const perPoint = Math.sqrt(ratingVariance / average(found.map((a) => (a - a0) ** 2)));
console.log(`usual accuracy = ${(a0 - gain * r0).toFixed(2)} + ${gain.toFixed(5)} * rating; ${perPoint.toFixed(1)} rating points per accuracy point`);
