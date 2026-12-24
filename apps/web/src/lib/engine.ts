/** Stockfish in the browser, for moves tried on the board. */
import { judgeMove, parseInfo, positionId, type Judgement, type RawLine } from "@chess/core";

const DEPTH = 14;
/** Stops early on slow devices so the screen stays responsive. */
const MAX_MS = 2500;

let worker: Worker | null = null;
let listener: ((line: string) => void) | null = null;
let queue: Promise<unknown> = Promise.resolve();
const cache = new Map<string, Promise<RawLine[]>>();

function start(): Worker {
  if (worker) return worker;
  worker = new Worker("/engine/stockfish-19-lite-single.js");
  worker.onmessage = (event) => listener?.(String(event.data));
  worker.onerror = () => listener?.("error");
  worker.postMessage("uci");
  return worker;
}

function run(fen: string, only: string, multipv = only ? 1 : 3, depth = DEPTH): Promise<RawLine[]> {
  const engine = start();
  return new Promise((resolve, reject) => {
    const lines = new Map<number, RawLine>();
    const timer = setTimeout(() => fail("The engine did not answer"), 30_000);
    const fail = (reason: string) => {
      clearTimeout(timer);
      listener = null;
      worker?.terminate();
      worker = null; // start afresh next time
      reject(new Error(reason));
    };
    listener = (text) => {
      if (text === "error") return fail("The engine could not start");
      const info = parseInfo(text);
      if (info) lines.set(info.multipv, { cp: info.cp, mate: info.mate, moves: info.moves.slice(0, 10) });
      if (!text.startsWith("bestmove")) return;
      clearTimeout(timer);
      listener = null;
      const found = [...lines.entries()].sort((a, b) => a[0] - b[0]).map(([, line]) => line);
      if (found.length) resolve(found);
      else reject(new Error("No moves in this position"));
    };
    engine.postMessage(`setoption name MultiPV value ${multipv}`);
    engine.postMessage(`position fen ${fen}`);
    engine.postMessage(`go depth ${depth} movetime ${MAX_MS}${only ? ` searchmoves ${only}` : ""}`);
  });
}

/** Three best lines for the side to move, or one line for the move `only`. */
export function search(fen: string, only = ""): Promise<RawLine[]> {
  const key = `${positionId(fen)} ${only}`;
  let result = cache.get(key);
  if (!result) {
    result = queue.then(() => run(fen, only));
    queue = result.catch(() => {});
    result.catch(() => cache.delete(key));
    cache.set(key, result);
  }
  return result;
}

/** Many moves looked at briefly, for an opponent that does not always pick the best. */
export function candidates(fen: string): Promise<RawLine[]> {
  const result = queue.then(() => run(fen, "", 20, 6));
  queue = result.catch(() => {});
  return result;
}

export const judge = (fen: string, uci: string, previous?: string): Promise<Judgement> =>
  judgeMove(fen, uci, search, { previous });
