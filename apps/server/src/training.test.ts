import { drillsFor, planSet, ratingAfter } from "@chess/core";
import Database from "better-sqlite3";
import { zstdCompressSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { openDatabase } from "./db/index.ts";
import { chessAccount, game, user } from "./db/schema.ts";
import { puzzleStore, SCHEMA } from "./training/puzzles.ts";
import { recordAttempt, trainingSet } from "./training/training.ts";
import { zstdLines } from "./training/zstd.ts";

const DAY = 86_400_000;

function store() {
  const db = new Database(":memory:");
  db.exec(SCHEMA);
  const themes = ["hangingPiece", "fork", "mateIn1", "defensiveMove"];
  for (let i = 0; i < 40; i++) {
    db.prepare("insert into puzzle values (?, ?, ?, ?, ?, '')").run(`p${i}`, "4k3/8/8/8/8/8/8/4K2R b K - 0 1", "e8d8 h1h8", 800 + i, themes[i % 4]);
    db.prepare("insert into puzzle_theme values (?, ?, ?)").run(themes[i % 4], 800 + i, `p${i}`);
  }
  return puzzleStore(db);
}

function account() {
  const db = openDatabase(":memory:");
  db.insert(user).values({ id: "u", name: "u", email: "u@example.test" }).run();
  db.insert(chessAccount).values({ id: 1, userId: "u", username: "u" }).run();
  db.insert(game).values({
    accountId: 1, url: "g", endTime: 1, timeClass: "rapid", timeControl: "600", rated: true, color: "white",
    outcome: "win", termination: "resigned", userRating: 600, opponent: "x", opponentRating: 600, pgn: '[Event "x"]\n\n1. e4 *',
  }).run();
  return db;
}

describe("choosing drills", () => {
  it("answers each kind of weakness", () => {
    expect(drillsFor("allowed:fork")).toEqual([{ kind: "avoid", themes: ["fork"] }]);
    expect(drillsFor("missed:free-piece")).toEqual([{ kind: "solve", themes: ["hangingPiece"] }]);
    expect(drillsFor("time-pressure")[0]!.seconds).toBe(20);
  });
  it("gives costlier habits more places, without revealing an order", () => {
    const slots = planSet([{ id: "allowed:fork", cost: 0.3 }, { id: "missed:pin", cost: 0.1 }], 8);
    expect(slots.filter((s) => s.reason === "allowed:fork")).toHaveLength(6);
    expect(slots.filter((s) => s.reason === "missed:pin")).toHaveLength(2);
  });
  it("moves the rating with results", () => {
    expect(ratingAfter(800, 800, true)).toBe(816);
    expect(ratingAfter(800, 800, false)).toBe(784);
  });
});

describe("training sets", () => {
  it("starts with basics and never repeats a solved puzzle", () => {
    const db = account();
    const puzzles = store();
    const first = trainingSet(db, 1, puzzles);
    expect(first).toMatchObject({ ready: true, rating: 800, tried: 0 });
    expect(first.items).toHaveLength(10);
    expect(new Set(first.items.map((i) => i.id)).size).toBe(10);

    for (const i of first.items) recordAttempt(db, 1, puzzles.get(i.id)!, i.kind, true, 800, 0);
    const next = trainingSet(db, 1, puzzles, DAY * 30);
    expect(next.items.some((i) => first.items.some((f) => f.id === i.id))).toBe(false);
  });

  it("brings a failed puzzle back until it has been solved three times", () => {
    const db = account();
    const puzzles = store();
    const puzzle = puzzles.get("p1")!;
    const repeats = (now: number) => trainingSet(db, 1, puzzles, now).items.filter((i) => i.repeat).map((i) => i.id);

    const lower = recordAttempt(db, 1, puzzle, "solve", false, 800, 0);
    expect(lower).toBeLessThan(800);
    expect(repeats(DAY / 2)).toEqual([]);
    expect(repeats(DAY)).toEqual(["p1"]);
    // Later tries do not move the rating.
    expect(recordAttempt(db, 1, puzzle, "solve", true, 800, DAY)).toBe(lower);
    recordAttempt(db, 1, puzzle, "solve", true, 800, DAY * 4);
    expect(repeats(DAY * 11)).toEqual(["p1"]);
    recordAttempt(db, 1, puzzle, "solve", true, 800, DAY * 11);
    expect(repeats(DAY * 100)).toEqual([]);
  });

  it("says so when the collection has not been built", () => {
    expect(trainingSet(account(), 1, null)).toMatchObject({ ready: false, items: [] });
  });
});

describe("reading the Lichess download", () => {
  const block = (text: string) => {
    const frame = zstdCompressSync(Buffer.from(text));
    const header = Buffer.alloc(12);
    header.writeUInt32LE(0x184d2a50, 0);
    header.writeUInt32LE(4, 4);
    header.writeUInt32LE(frame.length, 8);
    return Buffer.concat([header, frame]);
  };
  async function* pieces(data: Buffer) {
    for (let i = 0; i < data.length; i += 7) yield data.subarray(i, i + 7);
  }

  it("joins lines across blocks and chunks", async () => {
    const lines = [];
    for await (const line of zstdLines(pieces(Buffer.concat([block("one\ntw"), block("o\nthree\n")])))) lines.push(line);
    expect(lines).toEqual(["one", "two", "three"]);
  });
  it("refuses a download that stops early", async () => {
    const data = block("one\n");
    await expect(async () => {
      for await (const _ of zstdLines(pieces(data.subarray(0, data.length - 3))));
    }).rejects.toThrow("cut short");
  });
});
