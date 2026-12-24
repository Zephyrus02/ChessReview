import { Chess, type Square } from "chess.js";
import { useState } from "react";
import { Chessboard } from "react-chessboard";
import { boardTheme } from "../lib/board.ts";

interface Props {
  fen: string;
  orientation: "white" | "black";
  /** False while it is not your turn to move. */
  movable: boolean;
  lastMove?: string | null;
  arrows?: { startSquare: string; endSquare: string; color: string }[];
  onMove: (uci: string) => void;
}

/** A board you move on by dragging or by clicking two squares. Pawns promote to a queen. */
export function PlayBoard({ fen, orientation, movable, lastMove, arrows = [], onMove }: Props) {
  const [picked, setPicked] = useState<{ square: Square; fen: string } | null>(null);
  const selected = picked?.fen === fen ? picked.square : null;
  const position = new Chess(fen);
  const targets = selected ? position.moves({ square: selected, verbose: true }).map((m) => m.to) : [];

  function attempt(from: string, to: string): boolean {
    setPicked(null);
    if (!movable) return false;
    try {
      const move = new Chess(fen).move({ from, to, promotion: "q" });
      onMove(move.lan);
      return true;
    } catch {
      return false; // not a legal move
    }
  }

  const squareStyles: Record<string, React.CSSProperties> = {};
  if (lastMove) {
    for (const s of [lastMove.slice(0, 2), lastMove.slice(2, 4)]) squareStyles[s] = { backgroundColor: "rgba(255, 255, 51, 0.45)" };
  }
  if (selected) squareStyles[selected] = { backgroundColor: "rgba(255, 255, 51, 0.6)" };
  for (const t of targets) squareStyles[t] = { ...squareStyles[t], backgroundImage: "radial-gradient(rgba(0,0,0,.28) 18%, transparent 20%)" };

  return (
    <Chessboard
      options={{
        ...boardTheme,
        position: fen,
        boardOrientation: orientation,
        squareStyles,
        arrows,
        allowDrawingArrows: false,
        onPieceDrop: ({ sourceSquare, targetSquare }) => !!targetSquare && attempt(sourceSquare, targetSquare),
        onSquareClick: ({ square }) => {
          if (selected && targets.includes(square as Square)) return void attempt(selected, square);
          const own = position.get(square as Square)?.color === position.turn();
          setPicked(movable && own && square !== selected ? { square: square as Square, fen } : null);
        },
      }}
    />
  );
}
