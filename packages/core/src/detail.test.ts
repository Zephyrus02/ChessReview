import { Chess } from "chess.js";
import { describe, expect, it } from "vitest";
import { explainInDetail } from "./detail.ts";
import { forWhite, type Judgement } from "./judge.ts";

/** After 1.e4 e5 2.Nf3 Nc6 3.Nc3, Black plays Bc5 and can lose the e5 pawn. */
const chess = new Chess();
for (const san of ["e4", "e5", "Nf3", "Nc6", "Nc3"]) chess.move(san);
const line = (cp: number, ...moves: string[]) => ({ ...forWhite({ cp, mate: null }, true), moves });
const judgement: Judgement = {
  fen: chess.fen(),
  played: "f8c5",
  best: "g8f6",
  lines: [line(10, "g8f6", "f1b5", "f8b4"), line(20, "f8b4", "c3d5")],
  after: forWhite({ cp: 80, mate: null }, true),
  pointsLost: 0.07,
  accuracy: 70,
  label: "inaccuracy",
  reply: ["f3e5", "c6e5", "d2d4", "c5d6"],
};

describe("detailed explanation", () => {
  const sections = explainInDetail(judgement, "black", 5, 0.9);
  const text = (title: string) => sections.find((s) => s.title === title)!.points.join(" ");

  it("gives the change in winning chance and the time taken", () => {
    expect(text("What it changed")).toContain("with Nf6 to");
    expect(text("What it changed")).toContain("You spent 0.9 seconds on it. That was quick");
  });
  it("talks through the reply from the reader's side", () => {
    const after = text("What happens after Bc5");
    expect(after).toContain("They play Nxe5, which takes your pawn on e5.");
    expect(after).toContain("You play Nxe5, which takes back on e5.");
    expect(after).toContain("They play d4, which");
  });
  it("shows the better move and the alternatives", () => {
    expect(text("Why Nf6 was stronger")).toContain("You play Nf6");
    expect(text("Other moves to consider")).toContain("Bb4");
  });
  it("copes with an old review that has no reply saved", () => {
    const old = explainInDetail({ ...judgement, reply: null }, "black", 5);
    expect(old.map((s) => s.title)).not.toContain("What happens after Bc5");
  });
});
