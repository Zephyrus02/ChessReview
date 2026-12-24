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

export async function syncAccount(
  db: Db,
  account: { id: number; username: string },
  get: Get = chessComGet,
  /** Only the newest months. All of them when left out. */
  limit?: number,
): Promise<SyncStatus> {
  const status: SyncStatus = { running: true, monthsDone: 0, monthsTotal: 0, added: 0, skipped: 0, error: null };
  statuses.set(account.id, status);
  try {
    const list = await get<{ archives: string[] }>(`${playerUrl(account.username)}/games/archives`);
    const months = [...(list.data?.archives ?? [])].reverse().slice(0, limit); // newest first
    status.monthsTotal = months.length;

    for (const url of months) {
      const known = db.select().from(archive).where(and(eq(archive.accountId, account.id), eq(archive.url, url))).get();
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
            .values({ accountId: account.id, url, etag: result.etag })
            .onConflictDoUpdate({ target: [archive.accountId, archive.url], set: { etag: sql`excluded.etag` } })
            .run();
        });
      }
      status.monthsDone++;
    }
    db.update(chessAccount).set({ lastSyncedAt: Math.floor(Date.now() / 1000) }).where(eq(chessAccount.id, account.id)).run();
  } catch (error) {
    status.error = error instanceof Error ? error.message : String(error);
  } finally {
    status.running = false;
  }
  return status;
}
