import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createInterface } from "node:readline";
import { parseInfo, type EngineLine } from "@chess/core";

export { parseInfo, type EngineLine };

/** One Stockfish process. Run one search at a time. */
export class Engine {
  private proc: ChildProcessWithoutNullStreams;
  private listener: ((line: string) => void) | null = null;
  private failed: ((error: Error) => void) | null = null;
  private dead: Error | null = null;

  constructor(path: string) {
    this.proc = spawn(path);
    createInterface({ input: this.proc.stdout }).on("line", (l) => this.listener?.(l));
    const die = (error: Error) => {
      this.dead = error;
      this.failed?.(error);
    };
    this.proc.on("error", die);
    this.proc.on("exit", (code) => die(new Error(`Engine exited with code ${code}`)));
    this.proc.stdin.on("error", die);
  }

  private send(command: string) {
    this.proc.stdin.write(command + "\n");
  }

  private waitFor(command: string, done: (line: string) => boolean): Promise<void> {
    return new Promise((resolve, reject) => {
      if (this.dead) return reject(this.dead);
      this.failed = reject;
      this.listener = (line) => {
        if (!done(line)) return;
        this.listener = this.failed = null;
        resolve();
      };
      this.send(command);
    });
  }

  /** Set by init, for example "Stockfish 19". */
  name = "unknown engine";

  async init(options: Record<string, string | number> = {}) {
    await this.waitFor("uci", (l) => {
      if (l.startsWith("id name ")) this.name = l.slice(8);
      return l === "uciok";
    });
    for (const [name, value] of Object.entries(options)) this.send(`setoption name ${name} value ${value}`);
    await this.waitFor("isready", (l) => l === "readyok");
  }

  async analyse(fen: string, depth: number, multipv = 1, searchMoves: string[] = []): Promise<EngineLine[]> {
    this.send(`setoption name MultiPV value ${multipv}`);
    this.send(`position fen ${fen}`);
    const lines = new Map<number, EngineLine>();
    const only = searchMoves.length ? ` searchmoves ${searchMoves.join(" ")}` : "";
    await this.waitFor(`go depth ${depth}${only}`, (l) => {
      const info = parseInfo(l);
      if (info) lines.set(info.multipv, info);
      return l.startsWith("bestmove");
    });
    return [...lines.values()].sort((a, b) => a.multipv - b.multipv);
  }

  quit() {
    if (!this.dead) this.send("quit");
  }
}
