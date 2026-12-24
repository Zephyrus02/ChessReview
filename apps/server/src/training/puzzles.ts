/** The local sample of the Lichess puzzle database (CC0), built by `npm run puzzles`. */
import Database from "better-sqlite3";
import { existsSync } from "node:fs";

export interface Puzzle {
  id: string;
  fen: string;
  moves: string;
  rating: number;
  themes: string;
  opening: string;
}

export const WANTED = [
  "hangingPiece", "fork", "pin", "skewer", "discoveredAttack", "capturingDefender", "trappedPiece", "deflection",
  "mateIn1", "mateIn2", "backRankMate", "defensiveMove", "crushing", "opening", "middlegame", "endgame",
];

export const SCHEMA = `
  create table puzzle (id text primary key, fen text not null, moves text not null, rating integer not null,
    themes text not null, opening text not null);
  create table puzzle_theme (theme text not null, rating integer not null, id text not null);
  create index theme_rating on puzzle_theme (theme, rating);
`;

export interface PuzzleStore {
  get(id: string): Puzzle | null;
  /** A random puzzle near a rating with one of the themes, not in `skip`. */
  pick(options: { themes: string[]; rating: number; skip: Set<string>; openings?: string[]; withoutMate?: boolean }): Puzzle | null;
}

export function puzzleStore(db: Database.Database): PuzzleStore {
  const one = db.prepare("select * from puzzle where id = ?");
  const near = db.prepare(
    "select p.* from puzzle_theme t join puzzle p on p.id = t.id where t.theme = ? and t.rating between ? and ? order by random() limit 60",
  );
  return {
    get: (id) => (one.get(id) as Puzzle | undefined) ?? null,
    pick({ themes, rating, skip, openings = [], withoutMate }) {
      const order = [...themes].sort(() => Math.random() - 0.5);
      // Widen the rating window before giving up.
      for (const spread of [100, 250, 600, 2000]) {
        for (const theme of order) {
          const found = (near.all(theme, rating - spread, rating + spread) as Puzzle[])
            .filter((p) => !skip.has(p.id) && !(withoutMate && p.themes.includes("mate")));
          const familiar = found.find((p) => openings.some((o) => p.opening.includes(o)));
          if (familiar ?? found[0]) return familiar ?? found[0]!;
        }
      }
      return null;
    },
  };
}

const opened = new Map<string, PuzzleStore>();

export function openPuzzles(path: string): PuzzleStore | null {
  if (!opened.has(path)) {
    if (!existsSync(path)) return null;
    opened.set(path, puzzleStore(new Database(path, { readonly: true })));
  }
  return opened.get(path)!;
}
