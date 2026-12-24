import { memo } from "react";
import { defaultPieces } from "react-chessboard";

/** A light, non-interactive board for thumbnails. */
export const MiniBoard = memo(function MiniBoard({ fen, flipped }: { fen: string; flipped: boolean }) {
  const squares: string[] = [];
  for (const rank of fen.split(" ")[0]!.split("/")) {
    for (const char of rank) {
      if (/\d/.test(char)) squares.push(...Array<string>(Number(char)).fill(""));
      else squares.push((char === char.toUpperCase() ? "w" : "b") + char.toUpperCase());
    }
  }
  if (flipped) squares.reverse();
  return (
    <div aria-hidden className="grid aspect-square w-full grid-cols-8 grid-rows-8 overflow-hidden rounded">
      {squares.map((piece, i) => (
        <div key={i} className={`min-h-0 min-w-0 ${(Math.floor(i / 8) + i) % 2 ? "bg-board" : "bg-cream"}`}>
          {piece && defaultPieces[piece]?.({ svgStyle: { display: "block", width: "100%", height: "100%" } })}
        </div>
      ))}
    </div>
  );
});
