import { Chess } from "chess.js";
import { describe, expect, it } from "vitest";
import { addMove, applyUci, checkPlan, isStudy, reasonFor, toggleMark, type RawLine } from "./index.ts";

/** A stand-in engine: every move is level unless the test says otherwise. */
const engine = (scores: Record<string, number> = {}, replies: string[] = []) =>
  async (fen: string, only?: string): Promise<RawLine[]> => {
    const all = new Chess(fen).moves({ verbose: true }).map((m) => m.lan);
    const ordered = only ? [only] : [...replies.filter((r) => all.includes(r)), ...all.filter((m) => !replies.includes(m))];
    return ordered
      .map((m) => ({ cp: scores[m] ?? 0, mate: null, moves: [m] }))
      .sort((a, b) => b.cp - a.cp)
      .slice(0, 3);
  };

const start = new Chess().fen();
const arrow = (move: string) => ({ from: move.slice(0, 2), to: move.slice(2, 4) });

describe("checkPlan", () => {
  it("accepts sound moves", async () => {
    const result = await checkPlan(start, [arrow("g1f3"), arrow("g2g3")], [], engine({}, ["e7e5", "d7d5", "c7c5"]));
    expect(result.verdict).toBe("works");
    expect(result.line).toEqual(["Nf3", "e5", "g3"]);
  });
  it("rejects a move that loses too much", async () => {
    const result = await checkPlan(start, [arrow("f2f3")], [], engine({ f2f3: -300 }));
    expect(result.verdict).toBe("fails");
    expect(result.notes[0]).toContain("loses too much");
  });
  it("names the reply that punishes the next move", async () => {
    const base = engine({}, ["e7e5", "d7d5", "c7c5"]);
    const search = async (fen: string, only?: string) =>
      only === "g2g4" ? [{ cp: null, mate: -1, moves: ["g2g4", "d8h4"] }] : base(fen, only);
    const reply = async (fen: string, only?: string) => {
      const lines = await search(fen, only);
      // After f3 Black has only the reply that matters here.
      return !only && fen.includes(" b ") ? [{ cp: 0, mate: null, moves: ["e7e5"] }] : lines;
    };
    const result = await checkPlan(start, [arrow("f2f3"), arrow("g2g4")], [], reply);
    expect(result.verdict).toBe("fails");
    expect(result.notes.at(-1)).toBe("After e5, your next move g4 no longer works because of Qh4#.");
  });
  it("says when the plan needs the opponent to cooperate", async () => {
    // After e4, Black's best reply d5 makes e4-e5 bad; after other replies it is fine.
    const base = engine({}, ["d7d5", "a7a6", "h7h6"]);
    const search = async (fen: string, only?: string) => {
      const blocked = fen.startsWith("rnbqkbnr/ppp1pppp/8/3p4/4P3");
      return blocked && only === "e4e5" ? [{ cp: -400, mate: null, moves: ["e4e5"] }]
        : blocked && !only ? [{ cp: 0, mate: null, moves: ["e4d5"] }]
        : base(fen, only);
    };
    const result = await checkPlan(start, [arrow("e2e4"), arrow("e4e5")], [], search);
    expect(result.verdict).toBe("only-if");
    expect(result.notes.join(" ")).toContain("d5 stops the plan");
  });
  it("handles arrows that are not moves", async () => {
    expect((await checkPlan(start, [], [], engine())).verdict).toBe("invalid");
    expect((await checkPlan(start, [arrow("e4e5")], [], engine())).verdict).toBe("invalid");
    expect((await checkPlan(start, [arrow("e2e5")], [], engine())).verdict).toBe("fails");
  });
});

describe("side lines", () => {
  it("extends at the end and branches in the middle without losing anything", () => {
    let state = addMove([], null, 4, "e2e4");
    state = addMove(state.variations, state.cursor, 4, "e7e5");
    state = addMove(state.variations, { line: 0, length: 1 }, 4, "c7c5");
    expect(state.variations.map((v) => v.moves.join(" "))).toEqual(["e2e4 e7e5", "e2e4 c7c5"]);
    expect(addMove(state.variations, null, 4, "e2e4").cursor).toEqual({ line: 0, length: 1 });
  });
  it("toggles arrows and squares", () => {
    const one = toggleMark(undefined, "e2", "e4", "mine");
    expect(one.arrows).toHaveLength(1);
    expect(toggleMark(one, "e2", "e4", "theirs").arrows[0]!.kind).toBe("theirs");
    expect(toggleMark(one, "e2", "e4", "mine").arrows).toHaveLength(0);
    expect(toggleMark(one, "d4", "d4", "mine").squares).toEqual(["d4"]);
  });
  it("rejects bad data", () => {
    expect(isStudy({ variations: [{ from: 0, moves: ["e2e4"] }], drawings: {} })).toBe(true);
    expect(isStudy({ variations: [{ from: -1, moves: [] }], drawings: {} })).toBe(false);
    expect(isStudy({ variations: [], drawings: { x: { squares: ["z9"], arrows: [] } } })).toBe(false);
  });
});

describe("reasonFor", () => {
  it("reads captures and material from the line", () => {
    const chess = new Chess();
    for (const m of ["e2e4", "d7d5"]) applyUci(chess, m);
    expect(reasonFor(chess.fen(), { cp: 30, mate: null, white: 0.5, moves: ["e4d5", "d8d5"] })).toBe("It takes the pawn.");
  });
});
