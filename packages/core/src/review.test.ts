import { describe, expect, it } from "vitest";
import { describeMove, expectedPoints, formatEval, gameAccuracy, gameRating, labelFor, moveAccuracy } from "./review.ts";

describe("labels", () => {
  it("follows the published bands", () => {
    expect([0, 0.02, 0.05, 0.1, 0.2, 0.21].map((l) => labelFor(l, false))).toEqual(
      ["best", "excellent", "okay", "inaccuracy", "mistake", "blunder"],
    );
    expect(labelFor(0.03, true)).toBe("best");
  });
});

describe("game rating", () => {
  it("moves from the player's rating with their accuracy", () => {
    // 68 is about the usual accuracy at 600.
    expect(gameRating(68, 600, 30)).toBe(600);
    expect(gameRating(85, 600, 30)).toBe(900);
    expect(gameRating(50, 600, 30)).toBe(250);
    expect(gameRating(0, 400, 30)).toBe(100);
  });
  it("is left out for very short games", () => {
    expect(gameRating(90, 600, 9)).toBeNull();
    expect(gameRating(null, 600, 30)).toBeNull();
  });
});

describe("scores", () => {
  it("maps scores to winning chances", () => {
    expect(expectedPoints({ cp: 0, mate: null })).toBe(0.5);
    expect(expectedPoints({ cp: null, mate: 3 })).toBe(1);
    expect(expectedPoints({ cp: null, mate: 0 })).toBe(0);
  });
  it("rates accuracy between 0 and 100", () => {
    expect(moveAccuracy(0)).toBeCloseTo(100, 1);
    expect(moveAccuracy(1)).toBe(0);
    expect(gameAccuracy([100, 100, 20])!).toBeLessThan(220 / 3);
    expect(gameAccuracy([])).toBeNull();
  });
  it("formats evaluations", () => {
    expect(formatEval({ cp: 125, mate: null, white: 0.6 })).toBe("+1.25");
    expect(formatEval({ cp: null, mate: -2, white: 0 })).toBe("-M2");
    expect(formatEval({ cp: null, mate: 0, white: 1 })).toBe("1-0");
  });
});

describe("comments", () => {
  const level = { cp: 0, mate: null, white: 0.5 };
  it("explains a mate allowed by Black", () => {
    const text = describeMove({ san: "Nf6", bestSan: "g6", label: "blunder", white: false, before: level, after: { cp: null, mate: 1, white: 1 } });
    expect(text).toBe("Nf6 allows a forced mate in 1. g6 avoided it.");
  });
  it("says how the position changed", () => {
    const text = describeMove({ san: "a3", bestSan: "Nf3", label: "blunder", white: true, before: level, after: { cp: -500, mate: null, white: 0.14 } });
    expect(text).toContain("from level to lost");
    expect(text).toContain("Nf3 was stronger");
  });
});
