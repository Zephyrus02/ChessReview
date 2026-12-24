import { CLASSIFIER_VERSION, finalFen, isStudy, isValidUsername, openingFamily } from "@chess/core";
import { fromNodeHeaders } from "better-auth/node";
import { and, asc, count, desc, eq, inArray, isNull, like, ne, type SQL } from "drizzle-orm";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { DEPTHS, type Queue } from "../analysis/queue.ts";
import { auth } from "../auth/index.ts";
import { config } from "../config.ts";
import { insights, loadGames } from "../insights/insights.ts";
import { weekly } from "../insights/weekly.ts";
import { openPuzzles } from "../training/puzzles.ts";
import { recordAttempt, trainingSet } from "../training/training.ts";
import { chooseMove, recordDrill, repertoireFor } from "../insights/repertoire.ts";
import { ChessComError, chessComGet, playerUrl } from "../chesscom/client.ts";
import { syncAccount, syncStatus } from "../chesscom/sync.ts";
import type { Db } from "../db/index.ts";
import { analysis, chessAccount, game, job, move, study } from "../db/schema.ts";

export type GetUserId = (request: FastifyRequest) => Promise<string | null>;

export const sessionUserId: GetUserId = async (request) => {
  const session = await auth.api.getSession({ headers: fromNodeHeaders(request.headers) });
  return session?.user.id ?? null;
};

const PAGE_SIZE = 50;
const MAX_ACCOUNTS = 5;
const MAX_WAITING = 500;
const MAX_OPPONENTS = 10;
/** Enough to see what someone plays now. */
const OPPONENT_MONTHS = 3;

declare module "fastify" {
  interface FastifyRequest {
    userId: string;
  }
}

export function apiRoutes(db: Db, getUserId: GetUserId, queue: Queue) {
  return async (app: FastifyInstance) => {
    app.decorateRequest("userId", "");
    app.addHook("preHandler", async (request, reply) => {
      const userId = await getUserId(request);
      if (!userId) return reply.code(401).send({ error: "Please log in" });
      request.userId = userId;
    });

    /** The account only if it belongs to this user. */
    const ownAccount = (userId: string, id: number) =>
      db.select().from(chessAccount).where(and(eq(chessAccount.id, id), eq(chessAccount.userId, userId))).get();

    const listed = (userId: string, opponent: boolean) =>
      db.select().from(chessAccount).where(and(eq(chessAccount.userId, userId), eq(chessAccount.opponent, opponent))).all()
        .map((a) => ({ ...a, sync: syncStatus(a.id) }));
    const sync = (account: { id: number; username: string; opponent: boolean }) =>
      void syncAccount(db, account, chessComGet, account.opponent ? OPPONENT_MONTHS : undefined);

    app.get("/accounts", async (request) => listed(request.userId, false));
    app.get("/opponents", async (request) => listed(request.userId, true));

    /** Follow a username of your own, or look up an opponent. */
    async function follow(userId: string, raw: unknown, opponent: boolean, reply: FastifyReply) {
      const username = typeof raw === "string" ? raw.trim().toLowerCase() : "";
      if (!isValidUsername(username)) return reply.code(400).send({ error: "That is not a valid Chess.com username" });
      const where = and(eq(chessAccount.userId, userId), eq(chessAccount.username, username));
      const known = db.select().from(chessAccount).where(where).get();
      if (known && !known.opponent && opponent) return reply.code(400).send({ error: "That is one of your own usernames" });
      if (!known || known.opponent !== opponent) {
        const max = opponent ? MAX_OPPONENTS : MAX_ACCOUNTS;
        if (listed(userId, opponent).length >= max)
          return reply.code(400).send({ error: opponent ? `Keep up to ${max} opponents. Remove one first.` : `You can link up to ${max} usernames` });
      }
      try {
        await chessComGet(playerUrl(username));
      } catch (error) {
        if (error instanceof ChessComError && error.status === 404)
          return reply.code(404).send({ error: "No Chess.com player has that username" });
        return reply.code(502).send({ error: "Could not reach Chess.com. Try again shortly." });
      }
      db.insert(chessAccount).values({ userId, username, opponent })
        .onConflictDoUpdate({ target: [chessAccount.userId, chessAccount.username], set: { opponent } }).run();
      const account = db.select().from(chessAccount).where(where).get()!;
      if (!syncStatus(account.id)?.running) sync(account);
      return reply.code(201).send(account);
    }

    app.post<{ Body: { username?: unknown } }>("/accounts", (request, reply) =>
      follow(request.userId, request.body?.username, false, reply));
    app.post<{ Body: { username?: unknown } }>("/opponents", (request, reply) =>
      follow(request.userId, request.body?.username, true, reply));

    app.delete<{ Params: { id: string } }>("/accounts/:id", async (request, reply) => {
      const account = ownAccount(request.userId, Number(request.params.id));
      if (!account) return reply.code(404).send({ error: "Not found" });
      if (syncStatus(account.id)?.running) return reply.code(409).send({ error: "Wait for the import to finish" });
      db.delete(chessAccount).where(eq(chessAccount.id, account.id)).run();
      return reply.code(204).send();
    });

    app.post<{ Params: { id: string } }>("/accounts/:id/sync", async (request, reply) => {
      const account = ownAccount(request.userId, Number(request.params.id));
      if (!account) return reply.code(404).send({ error: "Not found" });
      if (!syncStatus(account.id)?.running) sync(account);
      return reply.code(202).send(syncStatus(account.id));
    });

    app.get<{ Querystring: Record<string, string | undefined> }>("/games", async (request, reply) => {
      const q = request.query;
      const account = ownAccount(request.userId, Number(q.accountId));
      if (!account) return reply.code(404).send({ error: "Not found" });

      const filters: SQL[] = [eq(game.accountId, account.id)];
      if (q.timeClass) filters.push(eq(game.timeClass, q.timeClass));
      if (q.color === "white" || q.color === "black") filters.push(eq(game.color, q.color));
      if (q.outcome === "win" || q.outcome === "loss" || q.outcome === "draw") filters.push(eq(game.outcome, q.outcome));
      if (q.search) filters.push(like(game.opening, `%${q.search}%`));
      const where = and(...filters);
      const page = Math.max(1, Math.floor(Number(q.page)) || 1);

      const total = db.select({ n: count() }).from(game).where(where).get()!.n;
      const rows = db.select().from(game).leftJoin(analysis, eq(analysis.gameId, game.id)).where(where)
        .orderBy(desc(game.endTime)).limit(PAGE_SIZE).offset((page - 1) * PAGE_SIZE).all();
      const games = rows.map(({ game: { pgn, ...rest }, analysis: review }) => ({
        ...rest,
        finalFen: finalFen(pgn),
        accuracy: (rest.color === "white" ? review?.whiteAccuracy : review?.blackAccuracy) ?? null,
      }));
      return { games, total, page, pageSize: PAGE_SIZE };
    });

    app.get<{ Querystring: { accountId?: string } }>("/stats", async (request, reply) => {
      const account = ownAccount(request.userId, Number(request.query.accountId));
      if (!account) return reply.code(404).send({ error: "Not found" });

      const rows = db
        .select({
          id: game.id, endTime: game.endTime, timeClass: game.timeClass, color: game.color,
          outcome: game.outcome, rating: game.userRating, opponent: game.opponent, opening: game.opening,
        })
        .from(game).where(eq(game.accountId, account.id)).orderBy(game.endTime).all();

      const tally = () => ({ win: 0, draw: 0, loss: 0 });
      const results = { all: tally(), white: tally(), black: tally() };
      const openings = new Map<string, ReturnType<typeof tally> & { name: string; games: number }>();
      const ratings: Record<string, [time: number, rating: number][]> = {};
      for (const row of rows) {
        results.all[row.outcome]++;
        results[row.color][row.outcome]++;
        (ratings[row.timeClass] ??= []).push([row.endTime, row.rating]);
        if (row.opening) {
          const name = openingFamily(row.opening);
          const entry = openings.get(name) ?? { name, games: 0, ...tally() };
          entry.games++;
          entry[row.outcome]++;
          openings.set(name, entry);
        }
      }
      return {
        total: rows.length,
        results,
        ratings,
        openings: [...openings.values()].sort((a, b) => b.games - a.games).slice(0, 6),
        recent: rows.slice(-60).map(({ id, outcome, opponent, endTime }) => ({ id, outcome, opponent, endTime })),
      };
    });

    const ownGame = (userId: string, id: number) =>
      db.select().from(game).innerJoin(chessAccount, eq(game.accountId, chessAccount.id))
        .where(and(eq(game.id, id), eq(chessAccount.userId, userId))).get();

    const waiting = (userId: string) =>
      db.select({ n: count() }).from(job).where(and(eq(job.userId, userId), ne(job.status, "error"))).get()!.n;

    app.get<{ Params: { id: string } }>("/games/:id/analysis", async (request, reply) => {
      const id = Number(request.params.id);
      if (!ownGame(request.userId, id)) return reply.code(404).send({ error: "Not found" });
      const review = db.select().from(analysis).where(eq(analysis.gameId, id)).get();
      const moves = review
        ? db.select().from(move).where(eq(move.analysisId, review.id)).orderBy(asc(move.ply)).all()
        : [];
      const current = db.select().from(job).where(eq(job.gameId, id)).get();
      // Games that will be analysed before this one, across all users.
      const ahead = current?.status === "queued"
        ? db.select().from(job).where(inArray(job.status, ["queued", "running"])).all().filter((j) =>
            j.gameId !== id && (j.status === "running" || j.priority > current.priority ||
              (j.priority === current.priority && j.createdAt < current.createdAt))).length
        : 0;
      return {
        job: current ? { status: current.status, done: current.done, total: current.total, error: current.error, ahead } : null,
        review: review ? { ...review, outdated: review.classifierVersion !== CLASSIFIER_VERSION, moves } : null,
      };
    });

    app.post<{ Params: { id: string }; Body: { depth?: unknown } }>("/games/:id/analysis", async (request, reply) => {
      const id = Number(request.params.id);
      const depth = Number(request.body?.depth ?? 16);
      if (!DEPTHS.includes(depth)) return reply.code(400).send({ error: "Unsupported depth" });
      if (!ownGame(request.userId, id)) return reply.code(404).send({ error: "Not found" });
      if (waiting(request.userId) >= MAX_WAITING) return reply.code(429).send({ error: "Too many games are already waiting" });
      queue.add(request.userId, id, depth, 1);
      return reply.code(202).send({});
    });

    app.delete<{ Params: { id: string } }>("/games/:id/analysis/job", async (request, reply) => {
      const id = Number(request.params.id);
      if (!ownGame(request.userId, id)) return reply.code(404).send({ error: "Not found" });
      db.delete(job).where(eq(job.gameId, id)).run();
      return reply.code(204).send();
    });

    app.get<{ Params: { id: string } }>("/games/:id/study", async (request, reply) => {
      const id = Number(request.params.id);
      if (!ownGame(request.userId, id)) return reply.code(404).send({ error: "Not found" });
      return db.select().from(study).where(eq(study.gameId, id)).get()?.data ?? { variations: [], drawings: {} };
    });

    app.put<{ Params: { id: string } }>("/games/:id/study", { bodyLimit: 100_000 }, async (request, reply) => {
      const id = Number(request.params.id);
      if (!ownGame(request.userId, id)) return reply.code(404).send({ error: "Not found" });
      const data = request.body;
      if (!isStudy(data)) return reply.code(400).send({ error: "Not a valid set of side lines and arrows" });
      db.insert(study).values({ gameId: id, data }).onConflictDoUpdate({ target: study.gameId, set: { data } }).run();
      return reply.code(204).send();
    });

    app.get("/jobs", async (request) => {
      const n = waiting(request.userId);
      const each = queue.secondsPerGame();
      return { waiting: n, secondsLeft: n && each ? Math.round(n * each) : null };
    });

    app.delete("/jobs", async (request, reply) => {
      db.delete(job).where(eq(job.userId, request.userId)).run();
      return reply.code(204).send();
    });

    /** Queues the newest games that have no review yet. */
    app.post<{ Params: { id: string }; Body: { count?: unknown; depth?: unknown } }>("/accounts/:id/analyse-latest", async (request, reply) => {
      const account = ownAccount(request.userId, Number(request.params.id));
      if (!account) return reply.code(404).send({ error: "Not found" });
      const count = Number(request.body?.count ?? 10);
      const depth = Number(request.body?.depth ?? 14);
      if (!DEPTHS.includes(depth) || !Number.isInteger(count) || count < 1) return reply.code(400).send({ error: "Unsupported choice" });
      const room = Math.min(count, MAX_WAITING - waiting(request.userId));
      const rows = db.select({ id: game.id }).from(game)
        .leftJoin(analysis, eq(analysis.gameId, game.id))
        .leftJoin(job, eq(job.gameId, game.id))
        .where(and(eq(game.accountId, account.id), isNull(analysis.id), isNull(job.gameId)))
        .orderBy(desc(game.endTime)).limit(Math.max(0, room)).all();
      for (const row of rows) queue.add(request.userId, row.id, depth);
      return reply.code(202).send({ added: rows.length });
    });

    app.get<{ Params: { id: string }; Querystring: { tz?: string } }>("/accounts/:id/insights", async (request, reply) => {
      const account = ownAccount(request.userId, Number(request.params.id));
      if (!account) return reply.code(404).send({ error: "Not found" });
      const tz = Math.max(-840, Math.min(840, Number(request.query.tz) || 0));
      return insights(db, account.id, tz);
    });

    app.get<{ Params: { id: string } }>("/accounts/:id/weekly", async (request, reply) => {
      const account = ownAccount(request.userId, Number(request.params.id));
      if (!account) return reply.code(404).send({ error: "Not found" });
      const { games, reviewed } = loadGames(db, account.id);
      return weekly(games, reviewed, Math.floor(Date.now() / 1000));
    });

    app.get<{ Params: { id: string } }>("/accounts/:id/training", async (request, reply) => {
      const account = ownAccount(request.userId, Number(request.params.id));
      if (!account) return reply.code(404).send({ error: "Not found" });
      return trainingSet(db, account.id, openPuzzles(config.puzzlePath));
    });

    app.post<{ Params: { id: string }; Body: { puzzleId?: unknown; kind?: unknown; solved?: unknown; rating?: unknown } }>(
      "/accounts/:id/training", async (request, reply) => {
        const account = ownAccount(request.userId, Number(request.params.id));
        if (!account) return reply.code(404).send({ error: "Not found" });
        const { puzzleId, kind, solved, rating } = request.body ?? {};
        const puzzle = openPuzzles(config.puzzlePath)?.get(String(puzzleId));
        if (!puzzle || !(kind === "solve" || kind === "avoid" || kind === "convert")) return reply.code(400).send({ error: "Unknown puzzle" });
        const start = Math.max(400, Math.min(2000, Math.round(Number(rating)) || 800));
        return { rating: recordAttempt(db, account.id, puzzle, kind, solved === true, start) };
      });

    app.get<{ Params: { id: string } }>("/accounts/:id/repertoire", async (request, reply) => {
      const account = ownAccount(request.userId, Number(request.params.id));
      if (!account) return reply.code(404).send({ error: "Not found" });
      return repertoireFor(db, account.id);
    });

    /** Choose the move to learn in a position. */
    app.put<{ Params: { id: string }; Body: { fen?: unknown; move?: unknown } }>("/accounts/:id/repertoire", async (request, reply) => {
      const account = ownAccount(request.userId, Number(request.params.id));
      if (!account) return reply.code(404).send({ error: "Not found" });
      if (!chooseMove(db, account.id, String(request.body?.fen), String(request.body?.move)))
        return reply.code(400).send({ error: "That is not a legal move in that position" });
      return reply.code(204).send();
    });

    /** Record a drill attempt. */
    app.post<{ Params: { id: string }; Body: { fen?: unknown; correct?: unknown } }>("/accounts/:id/repertoire/review", async (request, reply) => {
      const account = ownAccount(request.userId, Number(request.params.id));
      if (!account) return reply.code(404).send({ error: "Not found" });
      recordDrill(db, account.id, String(request.body?.fen), request.body?.correct === true);
      return reply.code(204).send();
    });

    app.get<{ Params: { id: string } }>("/games/:id", async (request, reply) => {
      const row = db.select().from(game)
        .innerJoin(chessAccount, eq(game.accountId, chessAccount.id))
        .where(and(eq(game.id, Number(request.params.id)), eq(chessAccount.userId, request.userId)))
        .get();
      if (!row) return reply.code(404).send({ error: "Not found" });
      return { ...row.game, username: row.chess_account.username };
    });
  };
}
