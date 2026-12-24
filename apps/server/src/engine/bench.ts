/** Times a depth 18, three line search on positions from one real game. */
import { parsePgn } from "@chess/core";
import { cpus } from "node:os";
import { Engine } from "./uci.ts";

const PGN = `1. e4 e5 2. Nc3 Nf6 3. Bc4 Nc6 4. d3 Bb4 5. Nge2 d5 6. exd5 Nxd5 7. Bxd5 Qxd5 8. O-O Qd8
9. Nd5 Bd6 10. f4 O-O 11. fxe5 Nxe5 12. Nef4 c6 13. Nc3 Bc5+ 14. d4 Bxd4+ 15. Qxd4 Qb6 16. Qxb6 axb6`;

const depth = Number(process.argv[2] ?? 18);
const threads = Math.max(1, cpus().length - 2);
const engine = new Engine(process.env.STOCKFISH_PATH ?? "stockfish");
await engine.init({ Threads: threads, Hash: 256 });

const { plies } = parsePgn(PGN);
const started = performance.now();
for (const ply of plies) await engine.analyse(ply.fen, depth, 3);
const seconds = (performance.now() - started) / 1000;
engine.quit();

console.log(`${plies.length} positions, depth ${depth}, 3 lines, ${threads} threads`);
console.log(`${(seconds / plies.length).toFixed(2)} s per position, ${seconds.toFixed(1)} s total`);
