import type { Evaluation, Label, StoredLine, Study, Motif, DrillKind } from "@chess/core";
import { index, integer, primaryKey, real, sqliteTable, text, unique } from "drizzle-orm/sqlite-core";
import { user } from "./auth-schema.ts";

export * from "./auth-schema.ts";

/** A Chess.com username that a user follows. The data is public, so this is not proof of ownership. */
export const chessAccount = sqliteTable(
  "chess_account",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    username: text("username").notNull(),
    lastSyncedAt: integer("last_synced_at"),
    /** Someone you are preparing to play, not one of your own usernames. */
    opponent: integer("opponent", { mode: "boolean" }).notNull().default(false),
  },
  (t) => [unique().on(t.userId, t.username)],
);

export const game = sqliteTable(
  "game",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    accountId: integer("account_id").notNull().references(() => chessAccount.id, { onDelete: "cascade" }),
    url: text("url").notNull(),
    pgn: text("pgn").notNull(),
    endTime: integer("end_time").notNull(),
    timeClass: text("time_class").notNull(),
    timeControl: text("time_control").notNull(),
    rated: integer("rated", { mode: "boolean" }).notNull(),
    color: text("color", { enum: ["white", "black"] }).notNull(),
    outcome: text("outcome", { enum: ["win", "loss", "draw"] }).notNull(),
    termination: text("termination").notNull(),
    userRating: integer("user_rating").notNull(),
    opponent: text("opponent").notNull(),
    opponentRating: integer("opponent_rating").notNull(),
    opening: text("opening"),
  },
  (t) => [unique().on(t.accountId, t.url), index("game_account_time").on(t.accountId, t.endTime)],
);

/** ETag per monthly archive, so unchanged months are not downloaded again. */
export const archive = sqliteTable(
  "archive",
  {
    accountId: integer("account_id").notNull().references(() => chessAccount.id, { onDelete: "cascade" }),
    url: text("url").notNull(),
    etag: text("etag"),
    /** Fetched after the month was over, so it can never gain another game. */
    complete: integer("complete", { mode: "boolean" }).notNull().default(false),
  },
  (t) => [primaryKey({ columns: [t.accountId, t.url] })],
);

export const analysis = sqliteTable("analysis", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  gameId: integer("game_id").notNull().unique().references(() => game.id, { onDelete: "cascade" }),
  depth: integer("depth").notNull(),
  engine: text("engine").notNull(),
  classifierVersion: integer("classifier_version").notNull(),
  whiteAccuracy: real("white_accuracy"),
  blackAccuracy: real("black_accuracy"),
  /** Engine lines for the last position, empty if the game is over there. */
  finalLines: text("final_lines", { mode: "json" }).$type<StoredLine[]>().notNull(),
  createdAt: integer("created_at").notNull(),
});

export const move = sqliteTable(
  "move",
  {
    analysisId: integer("analysis_id").notNull().references(() => analysis.id, { onDelete: "cascade" }),
    ply: integer("ply").notNull(),
    fen: text("fen").notNull(), // before the move
    played: text("played").notNull(),
    best: text("best").notNull(),
    lines: text("lines", { mode: "json" }).$type<StoredLine[]>().notNull(),
    after: text("after", { mode: "json" }).$type<Evaluation>().notNull(),
    pointsLost: real("points_lost").notNull(),
    accuracy: real("accuracy").notNull(),
    label: text("label").$type<Label>().notNull(),
    reply: text("reply", { mode: "json" }).$type<string[]>(),
    /** Worked out once on saving, because finding tactics is slow. */
    motifs: text("motifs", { mode: "json" }).$type<Motif[]>(),
  },
  (t) => [primaryKey({ columns: [t.analysisId, t.ply] })],
);

/** One waiting or running review per game. Finished jobs are removed. */
export const job = sqliteTable("job", {
  gameId: integer("game_id").primaryKey().references(() => game.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull(),
  depth: integer("depth").notNull(),
  status: text("status", { enum: ["queued", "running", "error"] }).notNull(),
  priority: integer("priority").notNull().default(0),
  done: integer("done").notNull().default(0),
  total: integer("total").notNull().default(0),
  error: text("error"),
  createdAt: integer("created_at").notNull(),
});

/** Raw engine output by position, shared by everyone. "move" is empty for a full search. */
export const positionCache = sqliteTable(
  "position_cache",
  {
    position: text("position").notNull(),
    move: text("move").notNull(),
    depth: integer("depth").notNull(),
    engine: text("engine").notNull(),
    lines: text("lines", { mode: "json" }).$type<{ cp: number | null; mate: number | null; moves: string[] }[]>().notNull(),
  },
  (t) => [primaryKey({ columns: [t.position, t.move, t.depth, t.engine] })],
);

/** A user's own side lines and arrows on a game. */
export const study = sqliteTable("study", {
  gameId: integer("game_id").primaryKey().references(() => game.id, { onDelete: "cascade" }),
  data: text("data", { mode: "json" }).$type<Study>().notNull(),
});

/** A move you have chosen to learn in a position, with its spaced repetition state. */
export const repertoire = sqliteTable(
  "repertoire",
  {
    accountId: integer("account_id").notNull().references(() => chessAccount.id, { onDelete: "cascade" }),
    position: text("position").notNull(),
    color: text("color", { enum: ["white", "black"] }).notNull(),
    move: text("move").notNull(),
    box: integer("box").notNull().default(0),
    nextDue: integer("next_due").notNull(),
  },
  (t) => [primaryKey({ columns: [t.accountId, t.position] })],
);

/** Puzzles tried. A failed one has a date to come back on. */
export const attempt = sqliteTable(
  "attempt",
  {
    accountId: integer("account_id").notNull().references(() => chessAccount.id, { onDelete: "cascade" }),
    puzzleId: text("puzzle_id").notNull(),
    kind: text("kind").$type<DrillKind>().notNull(),
    solved: integer("solved", { mode: "boolean" }).notNull(),
    box: integer("box").notNull().default(0),
    nextDue: integer("next_due"),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.accountId, t.puzzleId, t.kind] })],
);

export const trainer = sqliteTable("trainer", {
  accountId: integer("account_id").primaryKey().references(() => chessAccount.id, { onDelete: "cascade" }),
  rating: integer("rating").notNull(),
});
