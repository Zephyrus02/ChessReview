import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router";
import { FormStrip } from "../components/FormStrip.tsx";
import { MiniBoard } from "../components/MiniBoard.tsx";
import { RatingChart } from "../components/RatingChart.tsx";
import { ResultBar } from "../components/ResultBar.tsx";
import { api, type Account, type GamePage, type GameSummary, type Stats } from "../lib/api.ts";

const BADGE = { win: "bg-go-deep text-white", loss: "bg-loss text-ground", draw: "bg-raised text-ink" };
const WORD = { win: "Won", loss: "Lost", draw: "Draw" };
const ENDING: Record<string, string> = {
  resigned: "by resignation", checkmated: "by checkmate", timeout: "on time", abandoned: "by abandonment",
  stalemate: "by stalemate", repetition: "by repetition", agreed: "by agreement",
  insufficient: "not enough material", "50move": "50-move rule", timevsinsufficient: "on time, no mating material",
};

export function Games() {
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();

  const accounts = useQuery({
    queryKey: ["accounts"],
    queryFn: () => api<Account[]>("/accounts"),
    refetchInterval: (q) => (q.state.data?.some((a) => a.sync?.running) ? 1000 : false),
  });
  const account = accounts.data?.find((a) => String(a.id) === params.get("account")) ?? accounts.data?.[0];

  const filters = new URLSearchParams(params);
  filters.delete("account");
  if (account) filters.set("accountId", String(account.id));
  const games = useQuery({
    queryKey: ["games", filters.toString()],
    queryFn: () => api<GamePage>(`/games?${filters}`),
    enabled: !!account,
    placeholderData: keepPreviousData,
  });
  const stats = useQuery({
    queryKey: ["stats", account?.id],
    queryFn: () => api<Stats>(`/stats?accountId=${account!.id}`),
    enabled: !!account,
  });

  // Refresh while an import is running and once it finishes.
  const progress = `${account?.sync?.added}-${account?.sync?.running}`;
  useEffect(() => {
    void queryClient.invalidateQueries({ queryKey: ["games"] });
    void queryClient.invalidateQueries({ queryKey: ["stats"] });
  }, [progress, queryClient]);

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["accounts"] });
  const link = useMutation({
    mutationFn: (username: string) => api<Account>("/accounts", "POST", { username }),
    onSuccess: async (created) => {
      await refresh();
      setParams({ account: String(created.id) });
      setAdding(false);
    },
  });
  const sync = useMutation({ mutationFn: (id: number) => api(`/accounts/${id}/sync`, "POST"), onSuccess: refresh });
  const unlink = useMutation({
    mutationFn: (id: number) => api(`/accounts/${id}`, "DELETE"),
    onSuccess: async () => {
      await refresh();
      setParams({});
    },
  });
  const [count, setCount] = useState(10);
  const jobs = useQuery({
    queryKey: ["jobs"],
    queryFn: () => api<{ waiting: number; secondsLeft: number | null }>("/jobs"),
    refetchInterval: (q) => (q.state.data?.waiting ? 2000 : false),
  });
  const jobsChanged = () => queryClient.invalidateQueries({ queryKey: ["jobs"] });
  const analyse = useMutation({
    mutationFn: (id: number) => api(`/accounts/${id}/analyse-latest`, "POST", { count, depth: 14 }),
    onSuccess: jobsChanged,
  });
  const stop = useMutation({ mutationFn: () => api("/jobs", "DELETE"), onSuccess: jobsChanged });
  const waiting = jobs.data?.waiting ?? 0;
  const left = jobs.data?.secondsLeft;
  const timeLeft = left ? `, about ${left < 90 ? "a minute" : left < 5400 ? `${Math.round(left / 60)} minutes` : `${Math.round(left / 3600)} hours`} left` : "";
  // Show new accuracy scores as each review finishes.
  useEffect(() => void queryClient.invalidateQueries({ queryKey: ["games"] }), [waiting, queryClient]);
  const [adding, setAdding] = useState(false);
  const [ratingClass, setRatingClass] = useState<string | null>(null);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    link.mutate(String(new FormData(event.currentTarget).get("username")));
  }

  function setFilter(key: string, value: string) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key !== "page") next.delete("page");
    setParams(next, { replace: true });
  }

  if (accounts.isPending) return <p className="text-muted">Loading…</p>;
  if (accounts.error) return <p role="alert" className="text-loss">{accounts.error.message}</p>;

  const error = link.error ?? sync.error ?? unlink.error ?? analyse.error ?? stop.error ?? games.error ?? stats.error;
  const addForm = (
    <form onSubmit={submit} className="flex flex-wrap gap-2">
      <input className="field" name="username" placeholder="Chess.com username" aria-label="Chess.com username" required autoFocus />
      <button className="btn" disabled={link.isPending}>{link.isPending ? "Checking…" : "Add username"}</button>
    </form>
  );

  if (!account) {
    return (
      <div className="mx-auto mt-16 flex max-w-md flex-col items-center gap-4 text-center">
        <span className="text-6xl" aria-hidden>♞</span>
        <h1 className="text-3xl font-bold">Add a username to import its games</h1>
        <p className="text-muted">Only your public game history is read. No Chess.com password is needed.</p>
        {addForm}
        {error && <p role="alert" className="text-sm text-loss">{error.message}</p>}
      </div>
    );
  }

  const s = account.sync;
  const d = stats.data;
  const classes = Object.entries(d?.ratings ?? {}).sort((a, b) => b[1].length - a[1].length).map(([name]) => name);
  const shownClass = ratingClass && classes.includes(ratingClass) ? ratingClass : classes[0];
  const page = games.data?.page ?? 1;
  const pages = games.data ? Math.max(1, Math.ceil(games.data.total / games.data.pageSize)) : 1;
  const filtered = ["timeClass", "color", "outcome", "search"].some((k) => params.get(k));

  const chips = (key: string, label: string, options: [string, string][]) => (
    <div role="group" aria-label={label} className="flex rounded-lg bg-panel p-1">
      {[["", "All"] as [string, string], ...options].map(([value, text]) => (
        <button
          key={value} aria-pressed={(params.get(key) ?? "") === value} onClick={() => setFilter(key, value)}
          className="cursor-pointer rounded-md px-3 py-1.5 text-sm font-medium text-muted hover:text-ink aria-pressed:bg-raised aria-pressed:text-ink"
        >
          {text}
        </button>
      ))}
    </div>
  );

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <h1 className="text-3xl font-bold">{account.username}</h1>
        {accounts.data!.length > 1 && (
          <select className="field" value={account.id} onChange={(e) => setParams({ account: e.target.value })} aria-label="Switch username">
            {accounts.data!.map((a) => <option key={a.id} value={a.id}>{a.username}</option>)}
          </select>
        )}
        <span className="text-sm text-muted" aria-live="polite">
          {s?.running && `Importing month ${s.monthsDone} of ${s.monthsTotal}, ${s.added} games added`}
          {s && !s.running && !s.error && (s.added ? `${s.added} new games imported` : "Up to date")}
          {s?.error && <span className="text-loss">Import stopped: {s.error}. Run it again to continue.</span>}
        </span>
        <div className="ml-auto flex gap-2">
          <button className="btn" disabled={s?.running} onClick={() => sync.mutate(account.id)}>
            {s?.running ? "Importing…" : "Import new games"}
          </button>
          <button className="btn-plain" aria-expanded={adding} onClick={() => setAdding(!adding)}>Add username</button>
          <button
            className="btn-plain" disabled={s?.running}
            onClick={() => confirm(`Remove ${account.username} and its imported games?`) && unlink.mutate(account.id)}
          >
            Remove
          </button>
        </div>
        {s?.running && (
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-raised">
            <div className="h-full bg-go transition-[width]" style={{ width: `${(s.monthsDone / (s.monthsTotal || 1)) * 100}%` }} />
          </div>
        )}
        {adding && addForm}
      </div>
      {error && <p role="alert" className="text-sm text-loss">{error.message}</p>}

      {d && d.total > 0 && (
        <>
          <div className="rounded-2xl bg-panel p-5"><FormStrip recent={d.recent} /></div>
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1.5fr_1fr]">
            <section className="rounded-2xl bg-panel p-5">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-lg font-semibold">{shownClass && shownClass[0]!.toUpperCase() + shownClass.slice(1)} rating</h2>
                {classes.length > 1 && (
                  <select className="field py-1" value={shownClass} onChange={(e) => setRatingClass(e.target.value)} aria-label="Rating type">
                    {classes.map((c) => <option key={c}>{c}</option>)}
                  </select>
                )}
              </div>
              {shownClass && <RatingChart points={d.ratings[shownClass]!} />}
              <dl className="mt-4 grid grid-cols-3 gap-4 text-sm">
                {([["Overall", d.results.all], ["As white", d.results.white], ["As black", d.results.black]] as const).map(([label, t]) => (
                  <div key={label}>
                    <dt className="text-muted">{label}</dt>
                    <dd className="mb-1 font-semibold">{Math.round((t.win / (t.win + t.draw + t.loss || 1)) * 100)}% won</dd>
                    <ResultBar tally={t} label={label} />
                  </div>
                ))}
              </dl>
            </section>
            <section className="rounded-2xl bg-panel p-5">
              <h2 className="mb-3 text-lg font-semibold">Openings you play most</h2>
              <ul className="flex flex-col gap-1">
                {d.openings.map((o) => (
                  <li key={o.name}>
                    <button
                      className="w-full cursor-pointer rounded-lg px-2 py-1.5 text-left hover:bg-raised aria-pressed:bg-raised"
                      aria-pressed={params.get("search") === o.name}
                      onClick={() => setFilter("search", params.get("search") === o.name ? "" : o.name)}
                    >
                      <span className="mb-1 flex justify-between gap-2 text-sm">
                        <span className="truncate font-medium">{o.name}</span>
                        <span className="shrink-0 text-muted">{o.games} games</span>
                      </span>
                      <ResultBar tally={o} label={o.name} />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        </>
      )}

      <section>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <h2 className="mr-auto text-lg font-semibold">
            {games.data ? `${games.data.total.toLocaleString()} ${filtered ? "matching games" : "games"}` : "Games"}
          </h2>
          {waiting > 0 ? (
            <button className="btn-plain" onClick={() => stop.mutate()}>Analysing {waiting}{timeLeft}. Stop</button>
          ) : (
            <span className="flex gap-1">
              <select className="field py-1" value={count} onChange={(e) => setCount(Number(e.target.value))} aria-label="How many games to analyse">
                {[10, 50, 100, 500].map((n) => <option key={n} value={n}>{n} games</option>)}
              </select>
              <button className="btn" disabled={analyse.isPending} onClick={() => analyse.mutate(account.id)} title="Newest unreviewed games, at depth 14, in the background">
                Analyse latest
              </button>
            </span>
          )}
          {chips("outcome", "Result", [["win", "Won"], ["draw", "Draw"], ["loss", "Lost"]])}
          {chips("color", "Colour", [["white", "White"], ["black", "Black"]])}
          {classes.length > 1 && chips("timeClass", "Time control", classes.map((c) => [c, c[0]!.toUpperCase() + c.slice(1)]))}
          <input
            className="field" placeholder="Search openings" aria-label="Search openings"
            value={params.get("search") ?? ""} onChange={(e) => setFilter("search", e.target.value)}
          />
          {filtered && <button className="btn-plain" onClick={() => setParams({ account: String(account.id) })}>Clear filters</button>}
        </div>
        {games.data?.total === 0 && (
          <p className="rounded-2xl bg-panel p-8 text-center text-muted">
            {filtered ? "No games match these filters." : "No games yet. Import them to get started."}
          </p>
        )}
        <ul className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {games.data?.games.map((g) => <GameCard key={g.id} game={g} />)}
        </ul>
        {pages > 1 && (
          <div className="mt-4 flex items-center justify-center gap-3 text-sm">
            <button className="btn-plain" disabled={page <= 1} onClick={() => setFilter("page", String(page - 1))}>Newer games</button>
            <span className="text-muted tabular-nums">Page {page} of {pages}</span>
            <button className="btn-plain" disabled={page >= pages} onClick={() => setFilter("page", String(page + 1))}>Older games</button>
          </div>
        )}
      </section>
    </div>
  );
}

function GameCard({ game: g }: { game: GameSummary }) {
  return (
    <li>
      <Link to={`/games/${g.id}`} className="flex h-full gap-3 rounded-xl bg-panel p-3 transition-colors hover:bg-raised">
        <div className="w-24 shrink-0">{g.finalFen && <MiniBoard fen={g.finalFen} flipped={g.color === "black"} />}</div>
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex items-center gap-2">
            <span className={`rounded px-2 py-0.5 text-xs font-bold ${BADGE[g.outcome]}`}>{WORD[g.outcome]}</span>
            <span className="truncate text-xs text-muted">{ENDING[g.termination] ?? g.termination}</span>
            {g.accuracy !== null && (
              <span className="ml-auto shrink-0 rounded bg-cream px-1.5 text-xs font-bold text-ground tabular-nums" title="Your accuracy">
                {g.accuracy.toFixed(1)}
              </span>
            )}
          </div>
          <p className="mt-1 truncate font-semibold">
            vs {g.opponent} <span className="font-normal text-muted">({g.opponentRating})</span>
          </p>
          <p className="truncate text-sm text-muted">{g.opening ?? "Unknown opening"}</p>
          <p className="mt-auto flex justify-between text-xs text-muted">
            <span>{g.color === "white" ? "White" : "Black"}, {g.timeClass}</span>
            <span>{new Date(g.endTime * 1000).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}</span>
          </p>
        </div>
      </Link>
    </li>
  );
}
