import { normaliseGame, type ChessComGame } from "@chess/core";
import { and, eq, sql } from "drizzle-orm";
import type { Db } from "../db/index.ts";
import { archive, chessAccount, game } from "../db/schema.ts";
import { chessComGet, playerUrl } from "./client.ts";

export interface SyncStatus {
  running: boolean;
  monthsDone: number;
  monthsTotal: number;
  added: number;
  skipped: number;
  error: string | null;
}

const statuses = new Map<number, SyncStatus>();
export const syncStatus = (accountId: number) => statuses.get(accountId) ?? null;

type Get = typeof chessComGet;

/** Whether a monthly archive (".../2026/01") had finished, with a day to spare, at a time. */
function monthOver(url: string, at: number): boolean {
  const [year, month] = url.split("/").slice(-2).map(Number);
  // Months count from zero here, so this is the start of the following one.
  return at > Date.UTC(year!, month!, 1) / 1000 + 86_400;
}

export async function syncAccount(
  db: Db,
  account: { id: number; username: string },
  get: Get = chessComGet,
  /** Only the newest months. All of them when left out. */
  limit?: number,
  now = Math.floor(Date.now() / 1000),
): Promise<SyncStatus> {
  const status: SyncStatus = { running: true, monthsDone: 0, monthsTotal: 0, added: 0, skipped: 0, error: null };
  statuses.set(account.id, status);
  try {
    const list = await get<{ archives: string[] }>(`${playerUrl(account.username)}/games/archives`);
    const saved = new Map(db.select().from(archive).where(eq(archive.accountId, account.id)).all().map((a) => [a.url, a]));
    // Only set once an import has got all the way through.
    const finished = db.select().from(chessAccount).where(eq(chessAccount.id, account.id)).get()?.lastSyncedAt ?? 0;
    const months = [...(list.data?.archives ?? [])].reverse().slice(0, limit) // newest first
      .filter((url) => {
        const known = saved.get(url);
        return !known || !(known.complete || monthOver(url, finished));
      });
    status.monthsTotal = months.length;

    for (const url of months) {
      const known = saved.get(url);
      const result = await get<{ games: ChessComGame[] }>(url, known?.etag ?? null);
      if (result.data) {
        const rows: (typeof game.$inferInsert)[] = [];
        for (const raw of result.data.games) {
          const normalised = normaliseGame(raw, account.username);
          if (normalised) rows.push({ accountId: account.id, ...normalised });
          else status.skipped++;
        }
        db.transaction((tx) => {
          for (const row of rows) status.added += tx.insert(game).values(row).onConflictDoNothing().run().changes;
          tx.insert(archive)
            .values({ accountId: account.id, url, etag: result.etag, complete: monthOver(url, now) })
            .onConflictDoUpdate({
              target: [archive.accountId, archive.url],
              set: { etag: sql`excluded.etag`, complete: sql`excluded.complete` },
            })
            .run();
        });
      } else if (monthOver(url, now)) {
        db.update(archive).set({ complete: true }).where(and(eq(archive.accountId, account.id), eq(archive.url, url))).run();
      }
      status.monthsDone++;
    }
    db.update(chessAccount).set({ lastSyncedAt: now }).where(eq(chessAccount.id, account.id)).run();
  } catch (error) {
    status.error = error instanceof Error ? error.message : String(error);
  } finally {
    status.running = false;
  }
  return status;
}
