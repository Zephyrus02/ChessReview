import { describe, expect, it } from "vitest";
import { soundFor } from "./sound.ts";

describe("soundFor", () => {
  it("picks the most important event in a move", () => {
    expect(["e4", "Bxf3", "O-O", "O-O-O+", "e8=Q", "Qh5+", "Rd8#"].map(soundFor)).toEqual(
      ["move", "capture", "castle", "check", "confirmation", "check", "checkmate"],
    );
  });
});
