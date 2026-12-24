/** Chess.com asks for serial requests, so every user shares one queue. */
const USER_AGENT = "chess-game-reviewer/0.1";
const API = "https://api.chess.com/pub/player/";

let queue: Promise<unknown> = Promise.resolve();

export class ChessComError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export interface ApiResult<T> {
  /** null when the server says nothing changed since the given ETag. */
  data: T | null;
  etag: string | null;
}

const ATTEMPTS = 5;

async function request<T>(url: string, etag: string | null): Promise<ApiResult<T>> {
  for (let attempt = 1; ; attempt++) {
    const retry = () => new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
    let res: Response;
    let data: T | null = null;
    try {
      res = await fetch(url, {
        headers: { "User-Agent": USER_AGENT, ...(etag ? { "If-None-Match": etag } : {}) },
        signal: AbortSignal.timeout(60_000),
      });
      if (res.ok) data = (await res.json()) as T;
    } catch (error) {
      // Timeouts and dropped connections are usually temporary.
      if (attempt < ATTEMPTS) {
        await retry();
        continue;
      }
      throw error;
    }
    if (res.status === 304) return { data: null, etag };
    if ((res.status === 429 || res.status >= 500) && attempt < ATTEMPTS) {
      await retry();
      continue;
    }
    if (!res.ok) throw new ChessComError(`Chess.com returned ${res.status}`, res.status);
    return { data, etag: res.headers.get("etag") };
  }
}

export function chessComGet<T>(url: string, etag: string | null = null): Promise<ApiResult<T>> {
  if (!url.startsWith(API)) return Promise.reject(new Error("Refusing to fetch a non Chess.com URL"));
  const next = queue.then(() => request<T>(url, etag));
  queue = next.catch(() => {});
  return next;
}

export const playerUrl = (username: string) => API + encodeURIComponent(username.toLowerCase());
