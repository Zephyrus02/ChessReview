import type { Period, Weekly } from "@chess/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../lib/api.ts";

const facts = (p: Period) =>
  [
    `${p.games} games`,
    p.games ? `${Math.round(p.score * 100)}% score` : null,
    p.games ? `rating ${p.ratingChange > 0 ? "+" : ""}${p.ratingChange}` : null,
    p.accuracy !== null ? `accuracy ${p.accuracy.toFixed(0)} over ${p.analysed} analysed` : null,
  ].filter(Boolean).join(", ");

export function WeeklyReport({ accountId }: { accountId: number }) {
  const client = useQueryClient();
  const report = useQuery({ queryKey: ["weekly", accountId], queryFn: () => api<Weekly>(`/accounts/${accountId}/weekly`), staleTime: 0 });
  const analyse = useMutation({
    mutationFn: (count: number) => api(`/accounts/${accountId}/analyse-latest`, "POST", { count, depth: 14 }),
    onSuccess: () => client.invalidateQueries({ queryKey: ["jobs"] }),
  });
  if (report.error) return <p role="alert" className="text-sm text-loss">{report.error.message}</p>;
  const d = report.data;
  if (!d) return null;

  return (
    <section className="rounded-2xl bg-panel p-5">
      <h2 className="text-lg font-semibold">Your week</h2>
      {d.week.games === 0 ? (
        <p className="text-muted">No games in the last seven days. Import new games if you have played since.</p>
      ) : (
        <>
          <p>Last 7 days: {facts(d.week)}.</p>
          <p className="text-sm text-muted">The 7 days before: {facts(d.before)}.</p>
          {d.better.map((line) => <p key={line} className="mt-2 text-go">{line}</p>)}
          {d.worse.map((line) => <p key={line} className="mt-2 text-loss">{line}</p>)}
          {!d.better.length && !d.worse.length && (
            <p className="mt-2 text-sm text-muted">No clear change. Comparing needs 5 games, or 3 analysed ones, in both weeks.</p>
          )}
        </>
      )}
      {d.focus && (
        <p className="mt-3 rounded-lg bg-raised p-3">
          <b>Focus on this next: {d.focus.title.toLowerCase()}.</b> {d.focus.detail}
        </p>
      )}
      {d.unanalysed > 0 && (
        <button className="btn-plain mt-3" disabled={analyse.isPending || analyse.isSuccess} onClick={() => analyse.mutate(d.unanalysed)}>
          {analyse.isSuccess ? "Analysing in the background. Reopen this page later." : `Analyse this week's other ${d.unanalysed} games`}
        </button>
      )}
    </section>
  );
}
