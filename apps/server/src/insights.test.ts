import type { Judgement } from "@chess/core";
import { describe, expect, it } from "vitest";
import { openDatabase } from "./db/index.ts";
import { chessAccount, game, user } from "./db/schema.ts";
import { summarise, type GameRow, type ReviewedGame } from "./insights/insights.ts";
import { chooseMove, recordDrill, repertoireFor } from "./insights/repertoire.ts";

const row = (id: number, outcome: "win" | "loss"): GameRow => ({
  id, accountId: 1, url: `g${id}`, endTime: id * 100_000, timeClass: "rapid", timeControl: "600", rated: true,
  color: "white", outcome, termination: "resigned", userRating: 600, opponent: "x", opponentRating: 600,
  opening: "Italian Game Two Knights", pgn: '[Event "x"]\n\n1. e4 {[%clk 0:09:59]} 1... e5 {[%clk 0:09:50]} 2. Nf3 {[%clk 0:09:58]} 2... Nc6 *',
});

/** White leaves a rook for the knight to take. */
const blunder: Judgement & { ply: number } = {
  ply: 2, fen: "4k3/8/8/8/8/2n5/8/3RK1N1 w - - 0 1", played: "g1f3", best: "d1d3", label: "blunder",
  lines: [{ cp: 500, mate: null, white: 0.86, moves: ["d1d3"] }],
  after: { cp: -200, mate: null, white: 0.32 }, pointsLost: 0.5, accuracy: 5, reply: ["c3d1", "e1d1"],
};

describe("insights", () => {
  const games = [1, 2, 3, 4, 5, 6].map((id) => row(id, id === 1 ? "win" : "loss"));
  const reviewed: ReviewedGame[] = games.map((g) => ({ game: g, whiteAccuracy: 60, blackAccuracy: 80, moves: [blunder] }));

  it("reports a repeated tactic with its evidence", () => {
    const found = summarise(games, reviewed, 0);
    expect(found.tactics).toContainEqual({ role: "allowed", kind: "free-piece", count: 6, games: 6 });
    const finding = found.findings.find((f) => f.id === "allowed:free-piece")!;
    expect(finding).toMatchObject({ title: "You allow a free piece", games: 6, cost: 0.5 });
    expect(finding.examples).toHaveLength(3);
    expect(found.openings[0]).toMatchObject({ name: "Italian Game", color: "white", games: 6, accuracy: 60 });
  });

  it("stays quiet with too little evidence", () => {
    expect(summarise(games.slice(0, 3), reviewed.slice(0, 3), 0).findings).toEqual([]);
  });
});

describe("repertoire", () => {
  it("finds your usual positions and spaces out drills", () => {
    const db = openDatabase(":memory:");
    db.insert(user).values({ id: "u", name: "u", email: "u@example.test" }).run();
    db.insert(chessAccount).values({ id: 1, userId: "u", username: "u" }).run();
    for (let id = 1; id <= 4; id++) db.insert(game).values(row(id, "win")).run();

    const [first] = repertoireFor(db, 1);
    expect(first).toMatchObject({ color: "white", times: 4, path: [], chosen: null });
    expect(first!.yours[0]).toMatchObject({ san: "e4", times: 4, score: 1, book: true });

    expect(chooseMove(db, 1, first!.fen, "e2e5")).toBe(false);
    expect(chooseMove(db, 1, first!.fen, "d2d4")).toBe(true);
    recordDrill(db, 1, first!.fen, true, 0);
    expect(repertoireFor(db, 1)[0]!.chosen).toMatchObject({ san: "d4", box: 1, nextDue: 86_400_000 });
    recordDrill(db, 1, first!.fen, false, 5);
    expect(repertoireFor(db, 1)[0]!.chosen).toMatchObject({ box: 0, nextDue: 5 });
  }, 30_000); // reading the opening book takes a few seconds on a busy machine
});
