import { isStudy, pickMove, type Judgement, type RawLine } from "@chess/core";
import Database from "better-sqlite3";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { backup } from "./backup.ts";
import { syncAccount } from "./chesscom/sync.ts";
import { openDatabase } from "./db/index.ts";
import { chessAccount, user } from "./db/schema.ts";
import { summarise, type GameRow, type ReviewedGame } from "./insights/insights.ts";
import { weekly } from "./insights/weekly.ts";

const DAY = 86_400;
const NOW = 100 * DAY;

const game = (id: number, daysAgo: number, outcome: "win" | "loss", rating = 600): GameRow => ({
  id, accountId: 1, url: `g${id}`, endTime: NOW - daysAgo * DAY, timeClass: "rapid", timeControl: "600", rated: true,
  color: "white", outcome, termination: outcome === "loss" ? "timeout" : "resigned", userRating: rating,
  opponent: "x", opponentRating: 600, opening: null, pgn: '[Event "x"]\n\n1. e4 *',
});
const move = (label: Judgement["label"]): ReviewedGame["moves"][number] => ({
  ply: 0, fen: "4k3/8/8/8/8/8/4P3/4K3 w - - 0 1", played: "e2e4", best: "e2e4", label,
  lines: [{ cp: 0, mate: null, white: 0.5, moves: ["e2e4"] }], after: { cp: 0, mate: null, white: 0.5 },
  pointsLost: 0, accuracy: 100, reply: [], motifs: [],
});
const review = (g: GameRow, accuracy: number, label: Judgement["label"]): ReviewedGame =>
  ({ game: g, whiteAccuracy: accuracy, blackAccuracy: 50, moves: [move(label)] });

describe("importing again", () => {
  const month = (m: string) => `https://api.chess.com/pub/player/alice/games/2026/${m}`;
  const at = (m: number, d: number) => Date.UTC(2026, m - 1, d) / 1000;

  it("asks only for months that could hold new games", async () => {
    const db = openDatabase(":memory:");
    db.insert(user).values({ id: "u", name: "u", email: "u@example.test" }).run();
    db.insert(chessAccount).values({ id: 1, userId: "u", username: "alice" }).run();
    let months = ["01", "02", "03"];
    let broken = "";
    let asked: string[] = [];
    const get = (async (url: string) => {
      if (url.endsWith("/archives")) return { data: { archives: months.map(month) }, etag: null };
      if (url === broken) throw new Error("timed out");
      asked.push(url.slice(-2));
      return { data: { games: [] }, etag: "e" };
    }) as Parameters<typeof syncAccount>[2];
    const run = async (now: number) => {
      asked = [];
      await syncAccount(db, { id: 1, username: "alice" }, get, undefined, now);
      return asked;
    };

    // Stopped part way: the finished month that did arrive is not fetched again.
    broken = month("01");
    expect(await run(at(3, 10))).toEqual(["03", "02"]);
    broken = "";
    expect(await run(at(3, 11))).toEqual(["03", "01"]);
    expect(await run(at(3, 12))).toEqual(["03"]);
    // March was saved while still running, so it is checked once more after it ends.
    months = ["01", "02", "03", "04"];
    expect(await run(at(4, 5))).toEqual(["04", "03"]);
    expect(await run(at(4, 6))).toEqual(["04"]);
  });
});

describe("backups", () => {
  it("copies the database and keeps the newest seven", async () => {
    const folder = mkdtempSync(join(tmpdir(), "chess-backup-"));
    const source = join(folder, "live.db");
    const live = new Database(source);
    live.exec("create table t (n integer); insert into t values (42)");
    for (let day = 1; day <= 9; day++) await backup(source, join(folder, "copies"), new Date(Date.UTC(2026, 0, day)));
    const kept = readdirSync(join(folder, "copies")).sort();
    expect(kept).toHaveLength(7);
    expect(kept[0]).toBe("chess-2026-01-03.db");
    const copy = new Database(join(folder, "copies", kept.at(-1)!), { readonly: true });
    expect(copy.prepare("select n from t").get()).toEqual({ n: 42 });
    copy.close();
    live.close();
    rmSync(folder, { recursive: true });
  });
});

describe("weekly report", () => {
  const older = [1, 2, 3, 4, 5].map((id) => game(id, 10, "loss"));
  const newer = [6, 7, 8, 9, 10].map((id) => game(id, 2, "win", 600 + id));
  const reviewed = [...older.slice(0, 3).map((g) => review(g, 60, "blunder")), ...newer.slice(0, 3).map((g) => review(g, 80, "best"))];

  it("says what improved since the week before", () => {
    const report = weekly([...older, ...newer], reviewed, NOW);
    expect(report.week).toMatchObject({ games: 5, score: 1, analysed: 3, accuracy: 80, errors: 0, ratingChange: 4 });
    expect(report.before).toMatchObject({ games: 5, score: 0, accuracy: 60, errors: 1 });
    expect(report.unanalysed).toBe(2);
    expect(report.worse).toEqual([]);
    expect(report.better).toContain("Accuracy rose from 60 to 80.");
  });

  it("does not compare a quiet week", () => {
    const report = weekly(older, reviewed, NOW);
    expect(report).toMatchObject({ better: [], worse: [], unanalysed: 0 });
    expect(report.week.games).toBe(0);
  });
});

describe("move notes", () => {
  it("are checked on the way in and counted by reason", () => {
    const note = { tag: "Rushing" as const, text: "" };
    expect(isStudy({ variations: [], drawings: {}, notes: { "4": note } })).toBe(true);
    expect(isStudy({ variations: [], drawings: {}, notes: { "4": { tag: "Because", text: "" } } })).toBe(false);
    const g = game(1, 1, "loss");
    const found = summarise([g], [{ ...review(g, 60, "blunder"), notes: { "0": note } }], 0);
    expect(found.reasons).toEqual([{ name: "Rushing", moves: 1, errors: 1 }]);
    expect(found.losses).toEqual([{ name: "timeout", games: 1 }]);
  });
});

describe("sparring opponent", () => {
  const lines: RawLine[] = [
    { cp: 100, mate: null, moves: ["a"] },
    { cp: -200, mate: null, moves: ["b"] },
  ];
  it("mostly plays the better move, and blunders more often when weaker", () => {
    const share = (rating: number) =>
      Array.from({ length: 1000 }, (_, i) => pickMove(lines, rating, i / 1000)).filter((m) => m === "b").length;
    expect(pickMove(lines, 600, 0)).toBe("a");
    expect(share(600)).toBeGreaterThan(share(1200));
    expect(share(600)).toBeLessThan(500);
  });
  it("takes a mate in one", () => {
    expect(pickMove([{ cp: null, mate: 1, moves: ["m"] }, { cp: 900, mate: null, moves: ["q"] }], 600, 0.99)).toBe("m");
  });
});
