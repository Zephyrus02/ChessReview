/**
 * Collects rapid games rated 400-1300 through Chess.com's public API, for calibration.
 * Usage: npm run collect -- <seed username> [games per 100-point band]
 * Usernames are not stored. Safe to stop and run again.
 */
import { isValidUsername, type ChessComGame } from "@chess/core";
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chessComGet, playerUrl } from "../chesscom/client.ts";

type Game = ChessComGame & { accuracies?: { white: number; black: number } };

const DIR = resolve(fileURLToPath(import.meta.url), "../../../../../data/calibration");
const FILE = resolve(DIR, "games.jsonl");
const BANDS = [400, 500, 600, 700, 800, 900, 1000, 1100, 1200];
const PER_PLAYER = 8;

const [seed, targetArg] = process.argv.slice(2);
if (!seed || !isValidUsername(seed)) throw new Error("Give a Chess.com username to start from");
const target = Number(targetArg ?? 300);

/** Band of a game, by the average rating. 1300 itself counts in the top band. */
function bandOf(white: number, black: number): number | null {
  const avg = (white + black) / 2;
  return avg >= 400 && avg <= 1300 ? Math.min(1200, Math.floor(avg / 100) * 100) : null;
}

mkdirSync(DIR, { recursive: true });
const seen = new Set<string>();
const counts = new Map(BANDS.map((b) => [b, { random: 0, reviewed: 0 }]));
if (existsSync(FILE)) {
  for (const line of readFileSync(FILE, "utf8").split("\n").filter(Boolean)) {
    const g = JSON.parse(line);
    seen.add(g.url);
    counts.get(g.band)![g.sample as "random" | "reviewed"]++;
  }
}

/** Players still to visit, grouped by their rating band. */
const waiting = new Map(BANDS.map((b) => [b, [] as string[]]));
const known = new Set([seed.toLowerCase()]);
let visited = 0;

const short = (band: number) => {
  const c = counts.get(band)!;
  return Math.max(0, target - c.random) + Math.max(0, target - c.reviewed);
};

/** Visit a player from the band that needs the most games. */
function nextPlayer(): string | undefined {
  const bands = BANDS.filter((b) => waiting.get(b)!.length).sort((a, b) => short(b) - short(a));
  if (!bands.length) return undefined;
  const queue = waiting.get(bands[0]!)!;
  return queue.splice(Math.floor(Math.random() * queue.length), 1)[0];
}

function shuffle<T>(items: T[]): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [items[i], items[j]] = [items[j]!, items[i]!];
  }
  return items;
}

function keep(game: Game, sample: "random" | "reviewed"): boolean {
  const band = bandOf(game.white.rating, game.black.rating);
  if (band === null || seen.has(game.url) || counts.get(band)![sample] >= target) return false;
  seen.add(game.url);
  counts.get(band)![sample]++;
  appendFileSync(FILE, JSON.stringify({
    url: game.url, band, sample,
    endTime: game.end_time, timeControl: game.time_control,
    whiteRating: game.white.rating, blackRating: game.black.rating,
    whiteResult: game.white.result, blackResult: game.black.result,
    accuracies: game.accuracies ?? null,
    moves: game.pgn!.split("\n\n")[1]!.trim(), // headers hold the usernames
  }) + "\n");
  return true;
}

let username: string | undefined = seed;
while (username && BANDS.some((b) => short(b) > 0)) {
  try {
    const list = await chessComGet<{ archives: string[] }>(`${playerUrl(username)}/games/archives`);
    const latest = list.data?.archives.at(-1);
    const month = latest ? await chessComGet<{ games: Game[] }>(latest) : null;
    const games = (month?.data?.games ?? []).filter(
      (g) => g.rules === "chess" && g.time_class === "rapid" && g.rated && g.pgn?.includes("\n\n"),
    );
    shuffle(games);

    // Reviewed games are not a random sample, so results are fitted on the random ones only.
    let random = 0;
    let reviewed = 0;
    for (const g of games) if (random < PER_PLAYER && keep(g, "random")) random++;
    for (const g of games) if (g.accuracies && reviewed < PER_PLAYER && keep(g, "reviewed")) reviewed++;

    for (const g of games) {
      for (const p of [g.white, g.black]) {
        const name = p.username.toLowerCase();
        const band = bandOf(p.rating, p.rating);
        if (band === null || known.has(name) || !isValidUsername(name)) continue;
        if (waiting.get(band)!.length >= 500) continue;
        known.add(name);
        waiting.get(band)!.push(name);
      }
    }
  } catch (error) {
    console.error("skipped a player:", error instanceof Error ? error.message : error);
  }
  if (++visited % 50 === 0) {
    console.log(`${visited} players |`, BANDS.map((b) => `${b}:${counts.get(b)!.random}/${counts.get(b)!.reviewed}`).join(" "));
  }
  username = nextPlayer();
}
console.log("done", visited, "players");
console.log(Object.fromEntries(counts));
