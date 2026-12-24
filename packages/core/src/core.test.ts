import { describe, expect, it } from "vitest";
import { isValidUsername, normaliseGame, openingFromEcoUrl, parsePgn, type ChessComGame } from "./index.ts";

const game: ChessComGame = {
  url: "https://www.chess.com/game/live/1",
  pgn: '[Event "x"]\n\n1. e4 {[%clk 0:09:58.1]} 1... e5 {[%clk 0:09:55]} 2. Qh5 Nc6 1-0',
  end_time: 1_700_000_000,
  time_class: "rapid",
  time_control: "600",
  rules: "chess",
  rated: true,
  white: { username: "Alice", rating: 900, result: "win" },
  black: { username: "bob", rating: 880, result: "resigned" },
  eco: "https://www.chess.com/openings/Vienna-Game-Max-Lange-Defense-3.Bc4",
};

describe("normaliseGame", () => {
  it("describes the game from the player's side, ignoring username case", () => {
    expect(normaliseGame(game, "alice")).toMatchObject({
      color: "white", outcome: "win", termination: "resigned", opponent: "bob",
      opening: "Vienna Game Max Lange Defense",
    });
    expect(normaliseGame(game, "BOB")).toMatchObject({ color: "black", outcome: "loss", termination: "resigned" });
  });

  it("recognises draws", () => {
    const draw = { ...game, white: { ...game.white, result: "stalemate" }, black: { ...game.black, result: "stalemate" } };
    expect(normaliseGame(draw, "alice")?.outcome).toBe("draw");
  });

  it("skips variants and strangers", () => {
    expect(normaliseGame({ ...game, rules: "chess960" }, "alice")).toBeNull();
    expect(normaliseGame(game, "carol")).toBeNull();
  });
});

describe("parsePgn", () => {
  it("returns every ply with clocks", () => {
    const { plies, startFen } = parsePgn(game.pgn!);
    expect(plies.map((p) => p.san)).toEqual(["e4", "e5", "Qh5", "Nc6"]);
    expect(plies[0]!.clock).toBeCloseTo(598.1);
    expect(plies[2]!.clock).toBeNull();
    expect(startFen.startsWith("rnbqkbnr/pppppppp")).toBe(true);
  });
});

describe("helpers", () => {
  it("rejects usernames that could alter a URL", () => {
    expect(isValidUsername("Zephyrus02")).toBe(true);
    expect(isValidUsername("a/../b")).toBe(false);
  });
  it("handles a missing opening", () => expect(openingFromEcoUrl(undefined)).toBeNull());
});
