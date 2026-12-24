/** Opening positions from lichess-org/chess-openings (CC0). */
import { Chess } from "chess.js";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { ROOT } from "../config.ts";

/** A position without move counters. */
export const positionKey = (fen: string) => fen.split(" ").slice(0, 4).join(" ");

let book: Set<string> | null = null;

export function inBook(fen: string): boolean {
  if (!book) {
    book = new Set();
    for (const file of "abcde") {
      const rows = readFileSync(resolve(ROOT, `apps/server/openings/${file}.tsv`), "utf8").split("\n").slice(1);
      for (const row of rows) {
        const moves = row.split("\t")[2];
        if (!moves) continue;
        const chess = new Chess();
        for (const token of moves.split(" ")) {
          if (token.endsWith(".")) continue;
          chess.move(token);
          book.add(positionKey(chess.fen()));
        }
      }
    }
  }
  return book.has(positionKey(fen));
}
