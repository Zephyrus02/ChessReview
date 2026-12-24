import { Chess } from "chess.js";

export interface PlyInfo {
  san: string;
  from: string;
  to: string;
  /** Position after the move. */
  fen: string;
  /** Seconds left on the mover's clock, when the PGN records it. */
  clock: number | null;
}

export interface ParsedGame {
  startFen: string;
  plies: PlyInfo[];
}

export function parseClock(comment: string): number | null {
  const m = /\[%clk (\d+):(\d+):(\d+(?:\.\d+)?)\]/.exec(comment);
  return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : null;
}

export function parsePgn(pgn: string): ParsedGame {
  const chess = new Chess();
  chess.loadPgn(pgn);
  const clocks = new Map(chess.getComments().map((c) => [c.fen, parseClock(c.comment ?? "")]));
  const history = chess.history({ verbose: true });
  return {
    startFen: history[0]?.before ?? chess.fen(),
    plies: history.map((m) => ({
      san: m.san,
      from: m.from,
      to: m.to,
      fen: m.after,
      clock: clocks.get(m.after) ?? null,
    })),
  };
}
