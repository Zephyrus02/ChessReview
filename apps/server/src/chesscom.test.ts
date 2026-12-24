import { afterEach, describe, expect, it, vi } from "vitest";
import { chessComGet, playerUrl } from "./chesscom/client.ts";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("chessComGet", () => {
  it("retries a timeout and a server error", async () => {
    vi.useFakeTimers();
    const fetch = vi.fn()
      .mockRejectedValueOnce(new DOMException("timed out", "TimeoutError"))
      .mockResolvedValueOnce(new Response("", { status: 503 }))
      .mockResolvedValueOnce(Response.json({ ok: 1 }));
    vi.stubGlobal("fetch", fetch);
    const result = chessComGet(playerUrl("alice"));
    await vi.runAllTimersAsync();
    expect((await result).data).toEqual({ ok: 1 });
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it("does not retry a missing player", async () => {
    const fetch = vi.fn().mockResolvedValue(new Response("", { status: 404 }));
    vi.stubGlobal("fetch", fetch);
    await expect(chessComGet(playerUrl("nobody"))).rejects.toMatchObject({ status: 404 });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("refuses other hosts", async () => {
    await expect(chessComGet("https://example.com/")).rejects.toThrow("non Chess.com");
  });
});
