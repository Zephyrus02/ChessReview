import Fastify from "fastify";
import { beforeAll, describe, expect, it } from "vitest";
import { analyseGame } from "./analysis/analyse.ts";
import { createQueue } from "./analysis/queue.ts";
import { syncAccount } from "./chesscom/sync.ts";
import { openDatabase, type Db } from "./db/index.ts";
import { chessAccount, game, user } from "./db/schema.ts";
import { Engine, parseInfo } from "./engine/uci.ts";
import { apiRoutes } from "./routes/api.ts";

const archiveUrl = "https://api.chess.com/pub/player/alice/games/2026/01";
const fakeGet = (async (url: string, etag: string | null = null) => {
  if (url.endsWith("/archives")) return { data: { archives: [archiveUrl] }, etag: null };
  if (etag === "v1") return { data: null, etag };
  const player = (username: string, result: string) => ({ username, result, rating: 800 });
  const base = {
    pgn: "1. e4 e5 *", end_time: 1, time_class: "rapid", time_control: "600", rated: true,
    white: player("Alice", "win"), black: player("bob", "resigned"),
  };
  return {
    data: { games: [{ ...base, url: "g1", rules: "chess" }, { ...base, url: "g2", rules: "bughouse" }] },
    etag: "v1",
  };
}) as Parameters<typeof syncAccount>[2];

let db: Db;
let accountId: number;

beforeAll(() => {
  db = openDatabase(":memory:");
  for (const id of ["u1", "u2"]) db.insert(user).values({ id, name: id, email: `${id}@example.test` }).run();
  accountId = db.insert(chessAccount).values({ userId: "u1", username: "alice" }).returning().get().id;
});

describe("sync", () => {
  it("imports standard games once and skips unchanged months", async () => {
    const first = await syncAccount(db, { id: accountId, username: "alice" }, fakeGet);
    expect(first).toMatchObject({ added: 1, skipped: 1, error: null, running: false });
    const second = await syncAccount(db, { id: accountId, username: "alice" }, fakeGet);
    expect(second).toMatchObject({ added: 0, skipped: 0 });
    expect(db.select().from(game).all()).toHaveLength(1);
  });
});

describe("access control", () => {
  const appFor = async (userId: string | null) => {
    const app = Fastify();
    await app.register(apiRoutes(db, async () => userId, createQueue(db)), { prefix: "/api" });
    return app;
  };

  it("requires a login", async () => {
    const res = await (await appFor(null)).inject("/api/accounts");
    expect(res.statusCode).toBe(401);
  });

  it("summarises only the owner's games", async () => {
    const res = await (await appFor("u1")).inject(`/api/stats?accountId=${accountId}`);
    expect(res.json()).toMatchObject({ total: 1, results: { all: { win: 1, draw: 0, loss: 0 } } });
    expect((await (await appFor("u2")).inject(`/api/stats?accountId=${accountId}`)).statusCode).toBe(404);
  });

  it("hides one user's games from another", async () => {
    const gameId = db.select().from(game).get()!.id;
    const owner = await appFor("u1");
    const other = await appFor("u2");
    expect((await owner.inject(`/api/games/${gameId}`)).statusCode).toBe(200);
    expect((await other.inject(`/api/games/${gameId}`)).statusCode).toBe(404);
    expect((await other.inject(`/api/games?accountId=${accountId}`)).statusCode).toBe(404);
    expect((await other.inject({ method: "DELETE", url: `/api/accounts/${accountId}` })).statusCode).toBe(404);
  });
});

describe("engine", () => {
  it("parses search output and ignores bounds", () => {
    expect(parseInfo("info depth 9 multipv 2 score mate -3 nodes 50 pv e2e4 e7e5")).toMatchObject({
      multipv: 2, depth: 9, mate: -3, cp: null, nodes: 50, moves: ["e2e4", "e7e5"],
    });
    expect(parseInfo("info depth 9 score cp 20 lowerbound pv e2e4")).toBeNull();
  });

  it("finds a mate in one with real Stockfish", async () => {
    const engine = new Engine(process.env.STOCKFISH_PATH ?? "stockfish");
    await engine.init();
    const [best] = await engine.analyse("6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1", 8);
    engine.quit();
    expect(best).toMatchObject({ mate: 1 });
    expect(best!.moves[0]).toBe("a1a8");
  });
});

describe("review", () => {
  const pgn = "1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7# 1-0";
  const start = async () => {
    const engine = new Engine(process.env.STOCKFISH_PATH ?? "stockfish");
    await engine.init();
    return engine;
  };

  it("labels a short game with real Stockfish", async () => {
    const engine = await start();
    const review = await analyseGame({ db, engine, engineName: engine.name, pgn, depth: 10 });
    engine.quit();
    const labels = review!.moves.map((m) => m.label);
    expect(labels.slice(0, 3)).toEqual(["theory", "theory", "theory"]);
    expect(labels[5]).toBe("blunder");
    expect(labels[6]).toBe("best");
    expect(review!.moves[6]!.after).toEqual({ cp: null, mate: 0, white: 1 });
    expect(review!.finalLines).toEqual([]);
    expect(review!.whiteAccuracy!).toBeGreaterThan(review!.blackAccuracy!);
  }, 30_000);

  it("saves a queued review that only its owner can read", async () => {
    const row = db.insert(game).values({ ...db.select().from(game).get()!, id: undefined, url: "g3", pgn }).returning().get();
    const queue = createQueue(db, start);
    await queue.wake(); // as at server start, with nothing waiting
    queue.add("u1", row.id, 10);
    await queue.wake();

    const app = async (userId: string) => {
      const fastify = Fastify();
      await fastify.register(apiRoutes(db, async () => userId, queue), { prefix: "/api" });
      return fastify;
    };
    const mine = (await (await app("u1")).inject(`/api/games/${row.id}/analysis`)).json();
    expect(mine.job).toBeNull();
    expect(mine.review.moves).toHaveLength(7);
    const other = await app("u2");
    expect((await other.inject(`/api/games/${row.id}/analysis`)).statusCode).toBe(404);
    expect((await other.inject({ method: "POST", url: `/api/games/${row.id}/analysis`, payload: {} })).statusCode).toBe(404);
  }, 30_000);
});
