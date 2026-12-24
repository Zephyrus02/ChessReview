import { describe, expect, it } from "vitest";
import { finalFen, openingFamily } from "./summary.ts";

describe("summary helpers", () => {
  it("groups opening variations", () => {
    expect(openingFamily("Italian Game Two Knights Modern Bishops Opening")).toBe("Italian Game");
    expect(openingFamily("Caro Kann Defense Advance Variation")).toBe("Caro Kann Defense");
    expect(openingFamily("Ruy Lopez")).toBe("Ruy Lopez");
  });
  it("reads the final position", () => {
    expect(finalFen('[CurrentPosition "8/8/8/8/8/8/8/K6k w - -"]')).toBe("8/8/8/8/8/8/8/K6k w - -");
    expect(finalFen("1. e4 *")).toBeNull();
  });
});
