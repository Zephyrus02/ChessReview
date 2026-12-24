import { Chess } from "chess.js";
import { describe, expect, it } from "vitest";
import {
  bestCapture, explainMove, findThreat, forkTargets, isSacrifice, judgeMove, keyMoments, lineTactic, scoreAtRating,
  type RawLine,
} from "./index.ts";

const line = (cp: number, ...moves: string[]): RawLine => ({ cp, mate: null, moves });
const engine = (byMove: RawLine[], only?: RawLine) => async (_fen: string, move?: string) => (move ? [only!] : byMove);

describe("exchanges", () => {
  it("sees a free piece but not a defended one of equal value", () => {
    expect(bestCapture(new Chess("4k3/8/8/3n4/8/8/8/3RK3 w - - 0 1"))).toMatchObject({ square: "d5", gain: 3 });
    expect(bestCapture(new Chess("4k3/8/4p3/3n4/8/2N5/8/4K3 w - - 0 1"))).toBeNull();
  });
  it("finds forks and pins", () => {
    expect(forkTargets(new Chess("r3k3/2N5/8/8/8/8/8/4K3 b - - 0 1"), "c7").map((t) => t.type)).toEqual(["k", "r"]);
    expect(lineTactic(new Chess("4k3/8/2n5/1B6/8/8/8/4K3 b - - 0 1"), "b5")).toMatchObject({ kind: "pin" });
  });
});

describe("smart labels", () => {
  // Greek gift: the bishop takes h7 and can be taken by the king.
  const gift = "rnbq1rk1/pppn1ppp/4p3/3pP3/1b1P4/2NB1N2/PPP2PPP/R1BQK2R w KQ - 0 1";
  it("recognises a sacrifice", () => {
    expect(isSacrifice(gift, "d3h7")).toBe("b");
    expect(isSacrifice(gift, "e1g1")).toBeNull();
  });
  it("calls a sound sacrifice brilliant, but not an unsound one", async () => {
    const sound = await judgeMove(gift, "d3h7", engine([line(150, "d3h7", "g8h7"), line(20, "e1g1")]));
    expect(sound.label).toBe("brilliant");
    expect(sound.reply).toEqual(["g8h7"]);
    const unsound = await judgeMove(gift, "d3h7", engine([line(20, "e1g1")], line(-300, "d3h7", "g8h7")));
    expect(unsound.label).toBe("blunder");
  });
  it("calls the only good move critical, unless it is a recapture", async () => {
    const start = new Chess().fen();
    const lines = [line(20, "e2e4"), line(-250, "d2d4")];
    expect((await judgeMove(start, "e2e4", engine(lines))).label).toBe("critical");
    const taking = "4k3/8/8/3p4/4P3/8/8/4K3 w - - 0 1";
    const recapture = await judgeMove(taking, "e4d5", engine([line(20, "e4d5"), line(-250, "e1d2")]), { previous: "c6d5" });
    expect(recapture.label).toBe("best");
  });
});

describe("explanations", () => {
  it("says which piece was left hanging", async () => {
    const fen = "4k3/8/8/8/8/2n5/8/3RK1N1 w - - 0 1";
    const judged = await judgeMove(fen, "g1f3", engine([line(500, "d1d3")], line(-200, "g1f3", "c3d1", "e1d1")));
    expect(judged.label).toBe("blunder");
    expect(explainMove(judged, "white", 40)).toContain("Nxd1 wins your rook on d1");
  });
  it("says what was missed", async () => {
    const fen = "4k3/8/8/3q4/8/8/8/3RK3 w - - 0 1";
    const judged = await judgeMove(fen, "e1f2", engine([line(900, "d1d5")], line(-400, "e1f2")));
    expect(explainMove(judged, "white", 40)).toContain("You missed Rxd5, which wins their queen on d5.");
  });
});

describe("threats and moments", () => {
  it("reports a threat only when a free move would matter", async () => {
    const fen = "4k3/8/8/3q4/8/8/8/3RK3 b - - 0 1";
    const search = async (at: string) => (at.includes(" w ") ? [line(900, "d1d5")] : [line(-100, "d5d1")]);
    expect(await findThreat(fen, search)).toMatchObject({ uci: "d1d5", text: "The threat is Rxd5, winning the queen on d5." });
    const quiet = async (at: string) => [line(30, at.includes(" w ") ? "e2e4" : "e7e5")];
    expect(await findThreat(new Chess().fen(), quiet)).toBeNull();
  });
  it("picks the moves that mattered, in order", () => {
    const m = (label: "best" | "blunder" | "brilliant", pointsLost: number) => ({ label, pointsLost });
    expect(keyMoments([m("blunder", 0.3), m("best", 0), m("brilliant", 0), m("blunder", 0.5)])).toEqual([0, 2, 3]);
  });
  it("scores positions by rating", () => {
    expect(scoreAtRating(0, 600)).toBe(0.5);
    expect(scoreAtRating(300, 600)!).toBeLessThan(scoreAtRating(300, 1200)!);
    expect(scoreAtRating(300, 2000)).toBeNull();
  });
});
