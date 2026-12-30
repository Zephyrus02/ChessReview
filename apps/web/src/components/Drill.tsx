import { explainMove, expectedPoints, type TrainingItem } from "@chess/core";
import { Chess, type Square } from "chess.js";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Chessboard } from "react-chessboard";
import { judge, search } from "../lib/engine.ts";
import { play, soundFor } from "../lib/sound.ts";
import { BoardPage } from "./BoardPage.tsx";

const PROMPT = {
  solve: "Find the best move.",
  avoid: "Your move. Play something safe.",
  convert: "You are well ahead. Play six moves against the engine without letting it slip.",
};
const CONVERT_MOVES = 6;
/** Winning chances that count as having thrown the advantage away, and as having kept it. */
const LOST = 0.65;
const KEPT = 0.8;

const parts = (uci: string) => ({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
const played = (fen: string, moves: string[]) => {
  const chess = new Chess(fen);
  for (const uci of moves) chess.move(parts(uci));
  return chess.fen();
};

/** Where each kind of drill begins. */
function start(item: TrainingItem) {
  const setup = item.kind === "avoid" ? [] : item.kind === "solve" ? item.moves.slice(0, 1) : item.moves;
  return { fen: played(item.fen, setup), last: setup.at(-1) ?? null };
}

interface Result {
  solved: boolean;
  text: string;
}

interface Props {
  item: TrainingItem;
  onDone: (solved: boolean) => void;
  onNext: () => void;
  last: boolean;
  /** Shown above and below the puzzle, in the panel beside the board. */
  header: ReactNode;
  footer: ReactNode;
}

export function Drill({ item, onDone, onNext, last, header, footer }: Props) {
  const [{ fen, lastMove }, setBoard] = useState(() => ({ fen: start(item).fen, lastMove: start(item).last }));
  // The side you play is fixed at the start; in "convert" the engine may move first.
  const [color] = useState<"w" | "b">(() => {
    const turn = new Chess(start(item).fen).turn();
    return item.kind === "convert" ? (turn === "w" ? "b" : "w") : turn;
  });
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<Square | null>(null);
  const [step, setStep] = useState(1);
  const [made, setMade] = useState(0);
  const [left, setLeft] = useState(item.seconds);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => void (alive.current = false);
  }, []);

  function finish(solved: boolean, text: string) {
    setResult({ solved, text });
    setBusy(false);
    play(solved ? "confirmation" : "defeat", 0.2);
    onDone(solved);
  }

  function show(next: string, uci: string, san: string) {
    setBoard({ fen: next, lastMove: uci });
    play(soundFor(san));
  }

  useEffect(() => {
    if (left === null || result) return;
    if (left === 0) return finish(false, "Time ran out.");
    const timer = setTimeout(() => setLeft(left - 1), 1000);
    return () => clearTimeout(timer);
  });

  const engineFails = (error: unknown) => {
    setBusy(false);
    setResult({ solved: false, text: error instanceof Error ? error.message : "The engine failed. Skip this one." });
  };

  // In "convert" the engine answers whenever it is not your turn.
  useEffect(() => {
    if (item.kind !== "convert" || result || new Chess(fen).turn() === color) return;
    setBusy(true);
    search(fen).then((lines) => {
      if (!alive.current) return;
      const chess = new Chess(fen);
      const reply = chess.move(parts(lines[0]!.moves[0]!));
      show(chess.fen(), reply.lan, reply.san);
      if (chess.isGameOver()) finish(false, "The game ended without a win.");
      else setBusy(false);
    }, engineFails);
  }, [fen]); // eslint-disable-line react-hooks/exhaustive-deps

  async function solve(uci: string) {
    const chess = new Chess(fen);
    const move = chess.move(parts(uci));
    show(chess.fen(), move.lan, move.san);
    const expected = item.moves[step]!;
    // Any mate is as good as the listed one.
    if (move.lan !== expected && !chess.isCheckmate()) {
      const right = new Chess(fen).move(parts(expected));
      return finish(false, `${move.san} is not it. The move was ${right.san}.`);
    }
    if (chess.isCheckmate() || step + 1 >= item.moves.length) return finish(true, `${move.san} solves it.`);
    setBusy(true);
    setTimeout(() => {
      if (!alive.current) return;
      const reply = chess.move(parts(item.moves[step + 1]!));
      show(chess.fen(), reply.lan, reply.san);
      setStep(step + 2);
      setBusy(false);
    }, 450);
  }

  async function avoid(uci: string) {
    const chess = new Chess(fen);
    const move = chess.move(parts(uci));
    show(chess.fen(), move.lan, move.san);
    setBusy(true);
    const judged = await judge(fen, uci);
    if (!alive.current) return;
    const trap = new Chess(fen);
    const mistake = trap.move(parts(item.moves[0]!));
    const punish = trap.move(parts(item.moves[1]!));
    if (move.lan === mistake.lan) return finish(false, `${move.san} was the mistake made in the real game: ${punish.san} punishes it.`);
    // In a won position, giving material away barely changes the winning chances, so check both.
    const [best, after] = [judged.lines[0]!, judged.after];
    const dropped = best.cp !== null && after.cp !== null && (best.cp - after.cp) * (color === "w" ? 1 : -1) > 150;
    const safe = judged.pointsLost <= 0.05 && !dropped;
    const warning = ` The tempting mistake here was ${mistake.san}, met by ${punish.san}.`;
    const bad = ["inaccuracy", "mistake", "blunder"].includes(judged.label);
    const problem = bad ? explainMove(judged, color === "w" ? "white" : "black", 30) : `${move.san} gives away too much of your advantage.`;
    finish(safe, `${safe ? `${move.san} is safe.` : problem}${warning}`);
  }

  async function convert(uci: string) {
    const chess = new Chess(fen);
    const move = chess.move(parts(uci));
    show(chess.fen(), move.lan, move.san);
    if (chess.isCheckmate()) return finish(true, "Checkmate.");
    if (chess.isGameOver()) return finish(false, `${move.san} lets the game be drawn.`);
    setBusy(true);
    const [reply] = await search(chess.fen());
    if (!alive.current) return;
    const mine = 1 - expectedPoints(reply!);
    const count = made + 1;
    setMade(count);
    if (mine < LOST) return finish(false, `${move.san} lets most of the advantage go.`);
    if (count >= CONVERT_MOVES) return finish(mine >= KEPT, mine >= KEPT ? "You kept control." : "Still better, but much of the advantage has gone.");
    // Hand over to the engine.
    setBoard({ fen: chess.fen(), lastMove: move.lan });
  }

  function attempt(from: string, to: string): boolean {
    setSelected(null);
    if (busy || result || new Chess(fen).turn() !== color) return false;
    let uci: string;
    try {
      const promotes = new Chess(fen).move({ from, to, promotion: "q" }).promotion;
      uci = from + to + (promotes ? "q" : "");
    } catch {
      return false;
    }
    // A listed under-promotion still counts when you drag the pawn there.
    const listed = item.kind === "solve" ? item.moves[step] : undefined;
    if (listed && listed.startsWith(from + to)) uci = listed;
    void (item.kind === "solve" ? solve(uci) : item.kind === "avoid" ? avoid(uci) : convert(uci)).catch(engineFails);
    return true;
  }

  const targets = selected ? new Chess(fen).moves({ square: selected, verbose: true }).map((m) => m.to) : [];
  const squares: Record<string, React.CSSProperties> = {};
  if (lastMove) {
    for (const s of [lastMove.slice(0, 2), lastMove.slice(2, 4)]) squares[s] = { backgroundColor: "rgba(246, 246, 105, 0.5)" };
  }
  if (selected) squares[selected] = { backgroundColor: "rgba(246, 246, 105, 0.75)" };
  for (const t of targets) squares[t] = { ...squares[t], backgroundImage: "radial-gradient(rgba(0,0,0,.28) 18%, transparent 20%)" };

  return (
    <BoardPage
      board={
        <Chessboard
          options={{
            position: fen,
            boardOrientation: color === "w" ? "white" : "black",
            allowDrawingArrows: false,
            squareStyles: squares,
            darkSquareStyle: { backgroundColor: "#739552" },
            lightSquareStyle: { backgroundColor: "#ebecd0" },
            onPieceDrop: ({ sourceSquare, targetSquare }) => !!targetSquare && attempt(sourceSquare, targetSquare),
            onSquareClick: ({ square }) => {
              if (selected && targets.includes(square as Square)) return void attempt(selected, square);
              const piece = new Chess(fen).get(square as Square);
              setSelected(piece?.color === color && square !== selected ? (square as Square) : null);
            },
          }}
        />
      }
    >
      {header}
      <div className="rounded-2xl bg-panel p-5">
        <p className="text-lg font-semibold">{color === "w" ? "White" : "Black"} to play. {PROMPT[item.kind]}</p>
        {item.repeat && <p className="text-sm text-muted">One you missed before.</p>}
        {left !== null && !result && <p className="mt-2 font-display text-3xl font-bold tabular-nums">{left} s</p>}
        {item.kind === "convert" && !result && <p className="mt-2 text-sm text-muted">{made} of {CONVERT_MOVES} moves played</p>}
        {busy && !result && <p className="mt-2 text-sm text-muted">Thinking…</p>}
      </div>
      {result && (
        <div className="rounded-2xl bg-panel p-5" aria-live="polite">
          <p className={`text-xl font-bold ${result.solved ? "text-go" : "text-loss"}`}>{result.solved ? "Solved" : "Not this time"}</p>
          <p className="mt-1">{result.text}</p>
          {item.why && <p className="mt-3 text-sm text-muted">Why you got this one: {item.why}</p>}
          <button className="btn mt-4" onClick={onNext} autoFocus>{last ? "Finish set" : "Next puzzle"}</button>
        </div>
      )}
      {footer}
    </BoardPage>
  );
}
