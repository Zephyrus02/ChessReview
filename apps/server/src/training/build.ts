/**
 * Streams the Lichess puzzle database and keeps a sample of each theme at each level.
 * Source: https://database.lichess.org (CC0).
 */
import Database from "better-sqlite3";
import { renameSync, rmSync } from "node:fs";
import { config } from "../config.ts";
import { SCHEMA, WANTED, type Puzzle } from "./puzzles.ts";
import { zstdLines } from "./zstd.ts";

const URL = "https://database.lichess.org/lichess_db_puzzle.csv.zst";
const PER_BUCKET = 300;

const response = await fetch(URL);
if (!response.ok || !response.body) throw new Error(`Download failed (${response.status})`);

// Reservoir sampling: every good puzzle has the same chance, without holding millions.
const buckets = new Map<string, { seen: number; kept: Puzzle[] }>();
let read = 0;
for await (const line of zstdLines(response.body)) {
  const [id, fen, moves, rating, deviation, popularity, plays, themes, , opening = ""] = line.split(",");
  if (++read % 500_000 === 0) console.log(`${read.toLocaleString()} read`);
  const level = Number(rating);
  if (!(level >= 400 && level < 2000 && Number(deviation) <= 100 && Number(popularity) >= 80 && Number(plays) >= 100)) continue;
  const puzzle = { id: id!, fen: fen!, moves: moves!, rating: level, themes: themes!, opening };
  for (const theme of themes!.split(" ")) {
    if (!WANTED.includes(theme)) continue;
    const key = `${theme}:${Math.floor(level / 100)}`;
    const bucket = buckets.get(key) ?? buckets.set(key, { seen: 0, kept: [] }).get(key)!;
    bucket.seen++;
    if (bucket.kept.length < PER_BUCKET) bucket.kept.push(puzzle);
    else {
      const at = Math.floor(Math.random() * bucket.seen);
      if (at < PER_BUCKET) bucket.kept[at] = puzzle;
    }
  }
}

if (!buckets.size) throw new Error("No usable puzzles were found, so nothing was changed");

const target = config.puzzlePath;
rmSync(`${target}.new`, { force: true });
const db = new Database(`${target}.new`);
db.exec(SCHEMA);
const addPuzzle = db.prepare("insert or ignore into puzzle values (@id, @fen, @moves, @rating, @themes, @opening)");
const addTheme = db.prepare("insert into puzzle_theme values (?, ?, ?)");
db.transaction(() => {
  for (const [key, bucket] of buckets) {
    for (const puzzle of bucket.kept) {
      addPuzzle.run(puzzle);
      addTheme.run(key.split(":")[0], puzzle.rating, puzzle.id);
    }
  }
})();
const { n } = db.prepare("select count(*) n from puzzle").get() as { n: number };
db.close();
renameSync(`${target}.new`, target);
console.log(`Read ${read.toLocaleString()} puzzles, kept ${n.toLocaleString()} in ${target}`);
