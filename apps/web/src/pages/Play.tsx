import { expectedPoints, pickMove } from "@chess/core";
import { Chess } from "chess.js";
import { useEffect, useMemo, useState } from "react";
import { Link, Navigate, useSearchParams } from "react-router";
import { PlayBoard } from "../components/PlayBoard.tsx";
import { candidates, search } from "../lib/engine.ts";
import { play, prepareSound, soundFor } from "../lib/sound.ts";

const parts = (uci: string) => ({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });

/** Continue from any position against the engine. */
export function Play() {
  const [query] = useSearchParams();
  const startFen = query.get("fen") ?? "";
  const game = query.get("game");
  const rating = Number(query.get("rating")) || 800;
  const valid = useMemo(() => {
    try {
      return !!new Chess(startFen);
    } catch {
      return false;
    }
  }, [startFen]);
  if (!valid) return <Navigate to="/" replace />;
  return <Board key={startFen} startFen={startFen} rating={rating} back={game ? `/games/${game}` : "/"} />;
}

function Board({ startFen, rating, back }: { startFen: string; rating: number; back: string }) {
  const [mine] = useState(() => new Chess(startFen).turn());
  const [moves, setMoves] = useState<string[]>([]);
  const [level, setLevel] = useState<"near" | "stronger" | "full">("near");
  const [chances, setChances] = useState<{ fen: string; value: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(prepareSound, []);

  // Replayed each time, so repetition and the fifty-move rule are seen.
  const { chess, sans } = useMemo(() => {
    const chess = new Chess(startFen);
    const sans = moves.map((uci) => chess.move(parts(uci)).san);
    return { chess, sans };
  }, [startFen, moves]);
  const fen = chess.fen();
  const theirTurn = !chess.isGameOver() && chess.turn() !== mine;

  function add(uci: string) {
    play(soundFor(new Chess(fen).move(parts(uci)).san));
    setMoves([...moves, uci]);
  }

  useEffect(() => {
    if (!theirTurn || error) return;
    let current = true;
    const reply = level === "full"
      ? search(fen).then((lines) => lines[0]!.moves[0]!)
      : candidates(fen).then((lines) => pickMove(lines, level === "near" ? rating : rating + 400));
    // A short pause, so the reply does not land on top of your move.
    const pause = new Promise((r) => setTimeout(r, 400));
    Promise.all([reply, pause]).then(([uci]) => current && add(uci), (e: Error) => current && setError(e.message));
    return () => { current = false; };
  }, [fen, theirTurn, level, error]); // eslint-disable-line react-hooks/exhaustive-deps

  const assess = () =>
    search(fen).then((lines) => {
      const value = expectedPoints(lines[0]!);
      setChances({ fen, value: chess.turn() === mine ? value : 1 - value });
    }, (e: Error) => setError(e.message));

  const outcome = !chess.isGameOver() ? null
    : chess.isCheckmate() ? (chess.turn() === mine ? "Checkmate. The engine wins." : "Checkmate. You win.")
    : "Drawn.";
  const takeBack = () => {
    // Back to your previous turn.
    const keep = moves.length - (chess.turn() === mine ? 2 : 1);
    setMoves(moves.slice(0, Math.max(0, keep)));
    setChances(null);
  };

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,34rem)_1fr]">
      <div className="self-start">
        <PlayBoard
          fen={fen} orientation={mine === "w" ? "white" : "black"} lastMove={moves.at(-1)}
          movable={!chess.isGameOver() && chess.turn() === mine} onMove={add}
        />
      </div>
      <div className="flex flex-col gap-4">
        <Link to={back} className="text-sm text-muted hover:text-ink">‹ Back</Link>
        <div className="rounded-2xl bg-panel p-5">
          <h1 className="text-2xl font-bold">Play it out</h1>
          <p className="text-muted">You have the {mine === "w" ? "white" : "black"} pieces.</p>
          <label className="mt-3 flex items-center gap-2 text-sm">
            Opponent
            <select className="field" value={level} onChange={(e) => setLevel(e.target.value as typeof level)}>
              <option value="near">About your level</option>
              <option value="stronger">A step stronger</option>
              <option value="full">Full strength</option>
            </select>
          </label>
          <p className="mt-3 font-semibold" aria-live="polite">{outcome ?? (theirTurn ? "The engine is thinking…" : "Your move.")}</p>
          {error && <p role="alert" className="text-sm text-loss">{error}</p>}
          {chances?.fen === fen && <p className="text-sm text-muted">Your winning chances here are about {Math.round(chances.value * 100)}%.</p>}
          <div className="mt-4 flex flex-wrap gap-2">
            <button className="btn-plain" disabled={!moves.length} onClick={takeBack}>Take back</button>
            <button className="btn-plain" disabled={!moves.length} onClick={() => { setMoves([]); setChances(null); }}>Start over</button>
            <button className="btn-plain" disabled={chess.isGameOver()} onClick={assess}>How am I doing?</button>
          </div>
        </div>
        {sans.length > 0 && <p className="rounded-2xl bg-panel p-4 text-sm leading-relaxed">{sans.join(" ")}</p>}
      </div>
    </div>
  );
}
