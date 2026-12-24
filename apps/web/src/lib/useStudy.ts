import type { Study } from "@chess/core";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { api } from "./api.ts";

const EMPTY: Study = { variations: [], drawings: {} };

/** Side lines and arrows for a game, saved shortly after each change. */
export function useStudy(gameId: number) {
  const queryClient = useQueryClient();
  const key = ["study", gameId];
  const saved = useQuery({ queryKey: key, queryFn: () => api<Study>(`/games/${gameId}/study`), staleTime: Infinity });
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const unsaved = useRef<Study | null>(null);

  const flush = () => {
    clearTimeout(timer.current);
    const data = unsaved.current;
    if (!data) return;
    unsaved.current = null;
    api(`/games/${gameId}/study`, "PUT", data).then(
      () => setError(null),
      (e: Error) => setError(`Side lines and arrows were not saved: ${e.message}`),
    );
  };
  useEffect(() => flush, []); // eslint-disable-line react-hooks/exhaustive-deps

  /** Ignored until the saved copy has loaded, so it can never be overwritten by an empty one. */
  function update(change: (study: Study) => Study) {
    const current = queryClient.getQueryData<Study>(key);
    if (!current) return;
    const next = change(current);
    queryClient.setQueryData(key, next);
    unsaved.current = next;
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, 500);
  }

  return { study: saved.data ?? EMPTY, ready: !!saved.data, update, error: error ?? saved.error?.message ?? null };
}
