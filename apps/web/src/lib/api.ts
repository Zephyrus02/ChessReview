import type { Evaluation, Label } from "@chess/core";

export interface SyncStatus {
  running: boolean;
  monthsDone: number;
  monthsTotal: number;
  added: number;
  skipped: number;
  error: string | null;
}

export interface Account {
  id: number;
  username: string;
  lastSyncedAt: number | null;
  sync: SyncStatus | null;
}

export interface GameSummary {
  id: number;
  url: string;
  endTime: number;
  timeClass: string;
  timeControl: string;
  color: "white" | "black";
  outcome: "win" | "loss" | "draw";
  termination: string;
  userRating: number;
  opponent: string;
  opponentRating: number;
  opening: string | null;
  finalFen: string | null;
  accuracy: number | null;
}

export interface Tally {
  win: number;
  draw: number;
  loss: number;
}

export interface Stats {
  total: number;
  results: { all: Tally; white: Tally; black: Tally };
  ratings: Record<string, [time: number, rating: number][]>;
  openings: (Tally & { name: string; games: number })[];
  recent: { id: number; outcome: keyof Tally; opponent: string; endTime: number }[];
}

export interface GameDetail extends Omit<GameSummary, "finalFen" | "accuracy"> {
  pgn: string;
  username: string;
}

export interface GamePage {
  games: GameSummary[];
  total: number;
  page: number;
  pageSize: number;
}

export interface Line extends Evaluation {
  moves: string[];
}

export interface ReviewMove {
  ply: number;
  fen: string;
  played: string;
  best: string;
  lines: Line[];
  after: Evaluation;
  pointsLost: number;
  accuracy: number;
  label: Label;
  /** Missing on reviews saved before explanations were added. */
  reply: string[] | null;
}

export interface Analysis {
  job: { status: "queued" | "running" | "error"; done: number; total: number; error: string | null; ahead: number } | null;
  review: {
    depth: number;
    engine: string;
    outdated: boolean;
    whiteAccuracy: number | null;
    blackAccuracy: number | null;
    finalLines: Line[];
    moves: ReviewMove[];
  } | null;
}

export async function api<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    const problem = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(problem?.error ?? `Request failed (${res.status})`);
  }
  return (res.status === 204 ? undefined : await res.json()) as T;
}
