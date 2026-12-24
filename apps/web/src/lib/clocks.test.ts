import { describe, expect, it } from "vitest";
import { formatClock, timeSpent } from "./clocks.ts";
import { material } from "./material.ts";

describe("clocks", () => {
  it("works out thinking time per side, including increment", () => {
    expect(timeSpent([598, 595, 590, 600], "600+5")).toEqual([7, 10, 13, 0]);
    expect(timeSpent([100, null], "1/86400")).toEqual([null, null]);
  });
  it("shows tenths only when time is short", () => {
    expect(formatClock(605)).toBe("10:05");
    expect(formatClock(9.4)).toBe("0:09.4");
  });
});

describe("material", () => {
  it("lists captures and the lead", () => {
    const m = material("rnb1kbnr/pppppppp/8/8/8/8/PPPPPPP1/RNBQKBNR w KQkq - 0 1");
    expect(m.takenByWhite).toEqual(["bQ"]);
    expect(m.takenByBlack).toEqual(["wP"]);
    expect(m.lead).toBe(8);
  });
});
