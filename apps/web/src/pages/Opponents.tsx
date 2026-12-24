import type { Insights, Rate } from "@chess/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Bars } from "../components/Bars.tsx";
import { api, type Account, type Stats } from "../lib/api.ts";

const percent = (x: number) => `${Math.round(x * 100)}%`;
const TACTIC: Record<string, string> = {
  mate: "Checkmate", "free-piece": "Free piece", fork: "Fork", pin: "Pin", skewer: "Skewer",
  discovered: "Discovered attack", material: "Other material win",
};
const ENDING: Record<string, string> = {
  resigned: "Resigned", checkmated: "Checkmated", timeout: "Ran out of time", abandoned: "Left the game",
};

export function Opponents() {
  const client = useQueryClient();
  const list = useQuery({
    queryKey: ["opponents"],
    queryFn: () => api<Account[]>("/opponents"),
    refetchInterval: (q) => (q.state.data?.some((a) => a.sync?.running) ? 1000 : false),
  });
  const [chosen, setChosen] = useState<number | null>(null);
  const current = list.data?.find((a) => a.id === chosen) ?? list.data?.at(-1);
  const refresh = () => client.invalidateQueries({ queryKey: ["opponents"] });
  const add = useMutation({
    mutationFn: (username: string) => api<Account>("/opponents", "POST", { username }),
    onSuccess: async (created) => {
      await refresh();
      setChosen(created.id);
    },
  });
  const remove = useMutation({ mutationFn: (id: number) => api(`/accounts/${id}`, "DELETE"), onSuccess: refresh });
  const error = list.error ?? add.error ?? remove.error;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    add.mutate(String(new FormData(form).get("username")), { onSuccess: () => form.reset() });
  }

  return (
    <div className="flex flex-col gap-5">
      <h1 className="text-3xl font-bold">Opponents</h1>
      <p className="text-muted">
        See what someone usually plays, from their public games of the last three months. Use it to prepare before a game,
        never while one is going on.
      </p>
      <form onSubmit={submit} className="flex flex-wrap gap-2">
        <input className="field" name="username" placeholder="Their Chess.com username" aria-label="Opponent's Chess.com username" required />
        <button className="btn" disabled={add.isPending}>{add.isPending ? "Looking…" : "Look up"}</button>
      </form>
      {error && <p role="alert" className="text-sm text-loss">{error.message}</p>}
      {list.data && list.data.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {list.data.map((a) => (
            <button key={a.id} className="btn-plain aria-pressed:bg-go-deep" aria-pressed={a.id === current?.id} onClick={() => setChosen(a.id)}>
              {a.username}
            </button>
          ))}
        </div>
      )}
      {current && <Report key={current.id} account={current} onRemove={() => remove.mutate(current.id)} />}
    </div>
  );
}

function Report({ account, onRemove }: { account: Account; onRemove: () => void }) {
  const client = useQueryClient();
  const jobs = useQuery({
    queryKey: ["jobs"],
    queryFn: () => api<{ waiting: number }>("/jobs"),
    refetchInterval: (q) => (q.state.data?.waiting ? 2000 : false),
  });
  const waiting = jobs.data?.waiting ?? 0;
  const running = !!account.sync?.running;
  // Fetched again as the import and each review finish.
  const version = `${account.sync?.added}-${running}-${waiting}`;
  const stats = useQuery({
    queryKey: ["stats", account.id, version],
    queryFn: () => api<Stats>(`/stats?accountId=${account.id}`),
    placeholderData: (old) => old,
  });
  const insights = useQuery({
    queryKey: ["insights", account.id, version],
    queryFn: () => api<Insights>(`/accounts/${account.id}/insights`),
    placeholderData: (old) => old,
  });
  const analyse = useMutation({
    mutationFn: () => api(`/accounts/${account.id}/analyse-latest`, "POST", { count: 10, depth: 14 }),
    onSuccess: () => client.invalidateQueries({ queryKey: ["jobs"] }),
  });
  const s = stats.data;
  const d = insights.data;

  const errorRows = (rates: Rate[]) =>
    rates.filter((r) => r.moves > 0).map((r) => ({ name: r.name, value: r.errors, label: percent(r.errors), detail: `${r.moves} moves` }));
  const card = "rounded-2xl bg-panel p-5";

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-3">
        <p className="mr-auto" aria-live="polite">
          {running ? `Importing, ${account.sync!.added} games so far…`
            : account.sync?.error ? `Import stopped: ${account.sync.error}`
            : s ? `${s.total} games from the last three months.` : "Loading…"}
        </p>
        <button className="btn" disabled={running || waiting > 0 || analyse.isPending || !s?.total} onClick={() => analyse.mutate()}>
          {waiting > 0 ? `Analysing ${waiting}…` : "Analyse 10 more games"}
        </button>
        <button className="btn-plain" disabled={running} onClick={onRemove}>Remove</button>
      </div>
      {d && d.totalGames > 0 && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {(["white", "black"] as const).map((color) => (
            <section key={color} className={card}>
              <h2 className="mb-3 text-lg font-semibold">Openings as {color}</h2>
              <Bars rows={d.openings.filter((o) => o.color === color).map((o) => ({
                name: o.name, value: o.games, label: String(o.games), detail: `scores ${percent(o.score)}`,
              }))} />
            </section>
          ))}
          <section className={card}>
            <h2 className="mb-3 text-lg font-semibold">How they lose</h2>
            <Bars rows={d.losses.map((l) => ({ name: ENDING[l.name] ?? l.name, value: l.games, label: String(l.games), detail: "games" }))} />
          </section>
          <section className={card}>
            <h2 className="text-lg font-semibold">Common mistakes</h2>
            {d.analysedGames === 0 ? (
              <p className="text-muted">Analyse some of their games to see these.</p>
            ) : (
              <>
                <p className="mb-3 text-sm text-muted">From {d.analysedGames} analysed games. Treat small numbers with caution.</p>
                <Bars rows={d.tactics.filter((t) => t.role === "allowed").map((t) => ({
                  name: `Allows: ${(TACTIC[t.kind] ?? t.kind).toLowerCase()}`, value: t.count, label: String(t.count), detail: `${t.games} ${t.games === 1 ? "game" : "games"}`,
                }))} />
                <p className="mt-4 mb-2 text-sm text-muted">Share of their moves that are mistakes or blunders</p>
                <Bars rows={errorRows(d.phases)} />
              </>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
