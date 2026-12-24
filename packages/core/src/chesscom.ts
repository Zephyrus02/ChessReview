/** Shapes and normalisation for Chess.com's public API. */

export interface ChessComPlayer {
  username: string;
  rating: number;
  result: string;
}

export interface ChessComGame {
  url: string;
  pgn?: string;
  end_time: number;
  time_class: string;
  time_control: string;
  rules: string;
  rated: boolean;
  white: ChessComPlayer;
  black: ChessComPlayer;
  eco?: string;
}

export type Outcome = "win" | "loss" | "draw";

export interface NormalisedGame {
  url: string;
  pgn: string;
  endTime: number;
  timeClass: string;
  timeControl: string;
  rated: boolean;
  color: "white" | "black";
  outcome: Outcome;
  termination: string;
  userRating: number;
  opponent: string;
  opponentRating: number;
  opening: string | null;
}

const DRAWS = new Set(["agreed", "repetition", "stalemate", "insufficient", "50move", "timevsinsufficient"]);

export function isValidUsername(name: string): boolean {
  return /^[A-Za-z0-9_-]{2,50}$/.test(name);
}

/** Chess.com puts the opening name in the ECO page URL. */
export function openingFromEcoUrl(url: string | undefined): string | null {
  const slug = url?.split("/openings/")[1];
  if (!slug) return null;
  // Drop the trailing move list, e.g. "...-Variation-3.Nf3-Nc6"
  return slug.replace(/(-\d+\.{1,3}.*)$/, "").replace(/\.{3}.*$/, "").replaceAll("-", " ").trim() || null;
}

/** Returns null for variants, games without moves, and games the player is not in. */
export function normaliseGame(game: ChessComGame, username: string): NormalisedGame | null {
  if (game.rules !== "chess" || !game.pgn) return null;
  const me = username.toLowerCase();
  const color =
    game.white.username.toLowerCase() === me ? "white" : game.black.username.toLowerCase() === me ? "black" : null;
  if (!color) return null;

  const mine = game[color];
  const theirs = game[color === "white" ? "black" : "white"];
  const outcome: Outcome = mine.result === "win" ? "win" : DRAWS.has(mine.result) ? "draw" : "loss";
  const ecoUrl = game.eco ?? /\[ECOUrl "([^"]+)"\]/.exec(game.pgn)?.[1];

  return {
    url: game.url,
    pgn: game.pgn,
    endTime: game.end_time,
    timeClass: game.time_class,
    timeControl: game.time_control,
    rated: game.rated,
    color,
    outcome,
    // How the game ended: the loser's result code, or the shared draw code.
    termination: mine.result === "win" ? theirs.result : mine.result,
    userRating: mine.rating,
    opponent: theirs.username,
    opponentRating: theirs.rating,
    opening: openingFromEcoUrl(ecoUrl),
  };
}
