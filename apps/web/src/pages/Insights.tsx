import type { Group, Insights as Data, Rate, Results } from "@chess/core";
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { AccountHeading } from "../components/AccountHeading.tsx";
import { Bars } from "../components/Bars.tsx";
import { RatingChart } from "../components/RatingChart.tsx";
import { WeeklyReport } from "../components/WeeklyReport.tsx";
import { api } from "../lib/api.ts";
import { useAccount } from "../lib/useAccount.ts";

const percent = (x: number) => `${Math.round(x * 100)}%`;
const TACTIC: Record<string, string> = {
  mate: "Checkmate", "free-piece": "Free piece", fork: "Fork", pin: "Pin", skewer: "Skewer",
  discovered: "Discovered attack", material: "Other material win",
};

const rateRows = (rates: Rate[]) =>
  rates.filter((r) => r.moves > 0).map((r) => ({ name: r.name, value: r.errors, label: percent(r.errors), detail: `${r.moves.toLocaleString()} moves` }));
const resultRows = (rows: (Results & { name: string })[]) =>
  rows.map((r) => ({ name: r.name, value: r.score, label: percent(r.score), detail: `${r.games.toLocaleString()} games` }));

function Card({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section className="rounded-2xl bg-panel p-5">
      <h2 className="text-lg font-semibold">{title}</h2>
      {note && <p className="mb-3 text-sm text-muted">{note}</p>}
      <div className={note ? "" : "mt-3"}>{children}</div>
    </section>
  );
}

function Fact({ value, text }: { value: string; text: string }) {
  return (
    <div className="rounded-2xl bg-panel p-5">
      <p className="font-display text-3xl font-bold tabular-nums">{value}</p>
      <p className="text-sm text-muted">{text}</p>
    </div>
  );
}

function GroupTable({ rows }: { rows: Group[] }) {
  return (
    <table className="w-full text-sm">
      <thead className="text-left text-muted">
        <tr>
          <th className="py-1 font-medium">Name</th>
          <th className="py-1 text-right font-medium">Games</th>
          <th className="py-1 text-right font-medium">Score</th>
          <th className="py-1 text-right font-medium">Accuracy</th>
        </tr>
      </thead>
      <tbody className="tabular-nums">
        {rows.map((r) => (
          <tr key={r.name} className="border-t border-line">
            <td className="py-1.5 capitalize">{r.name}</td>
            <td className="py-1.5 text-right">{r.games.toLocaleString()}</td>
            <td className="py-1.5 text-right font-semibold">{percent(r.score)}</td>
            <td className="py-1.5 text-right">
              {r.accuracy?.toFixed(1) ?? "–"}
              {r.analysed > 0 && <span className="text-xs text-muted"> ({r.analysed})</span>}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function Insights() {
  const chosen = useAccount();
  const { account, accounts } = chosen;
  const data = useQuery({
    queryKey: ["insights", account?.id],
    queryFn: () => api<Data>(`/accounts/${account!.id}/insights?tz=${-new Date().getTimezoneOffset()}`),
    enabled: !!account,
    staleTime: 0,
  });

  if (accounts.data && !account) return <p className="text-muted">Add a username on the <Link to="/" className="underline">games page</Link> first.</p>;
  if (data.error) return <p role="alert" className="text-loss">{data.error.message}</p>;
  if (!data.data) return <p className="text-muted">Working through your games…</p>;
  const d = data.data;
  const few = d.analysedGames < 20;

  return (
    <div className="flex flex-col gap-6">
      <AccountHeading title="Insights" {...chosen} />
      <p className="text-muted">
        Based on {d.analysedGames.toLocaleString()} analysed games out of {d.totalGames.toLocaleString()}.
        {few && <> Patterns get reliable from about 20: <Link to="/" className="underline">analyse more games</Link>.</>}
      </p>

      <WeeklyReport key={account!.id} accountId={account!.id} />

      <Card title="What to work on" note="Repeated patterns, costliest first. Each needs at least five games behind it.">
        {d.findings.length === 0 ? (
          <p className="text-muted">Nothing repeats often enough yet.</p>
        ) : (
          <ol className="flex flex-col divide-y divide-line">
            {d.findings.slice(0, 6).map((f) => (
              <li key={f.id} className="py-3">
                <h3 className="font-semibold">{f.title}</h3>
                <p className="text-sm text-muted">{f.detail}</p>
                <p className="mt-1 flex flex-wrap gap-2 text-sm">
                  {f.examples.map((e, i) => (
                    <Link key={e.gameId} to={`/games/${e.gameId}?ply=${e.ply + 1}`} className="btn-plain py-1">See example {i + 1}</Link>
                  ))}
                </p>
              </li>
            ))}
          </ol>
        )}
      </Card>

      {d.analysedGames > 0 && (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <Fact value={`${d.converting.won} of ${d.converting.games}`} text="clearly winning games you went on to win" />
            <Fact value={`${d.saving.saved} of ${d.saving.games}`} text="clearly lost games you still drew or won" />
            <Fact value={`${d.punishing.taken} of ${d.punishing.chances}`} text="opponent mistakes you answered well" />
          </div>
          <div className="grid gap-6 lg:grid-cols-2">
            <Card title="Accuracy by game" note="Your accuracy in each analysed game, oldest first.">
              <RatingChart points={d.accuracy} name="Accuracy" />
            </Card>
            <Card title="Mistakes by stage" note="Share of your moves that were mistakes or blunders.">
              <Bars rows={rateRows(d.phases)} />
            </Card>
            <Card title="Mistakes by time spent on the move" note="Share of those moves that were mistakes or blunders.">
              <Bars rows={rateRows(d.timeSpent)} />
            </Card>
            <Card title="Mistakes by time left on your clock" note="Share of those moves that were mistakes or blunders.">
              <Bars rows={rateRows(d.clockLeft)} />
            </Card>
            {d.reasons.length > 0 && (
              <Card title="Mistakes by your reason" note="From the notes you left on moves. Share that were mistakes or blunders.">
                <Bars rows={rateRows(d.reasons)} />
              </Card>
            )}
            {(["allowed", "missed"] as const).map((role) => (
              <Card key={role} title={role === "allowed" ? "Tactics you allow" : "Tactics you miss"} note="Times it happened in analysed games.">
                <Bars rows={d.tactics.filter((t) => t.role === role).map((t) => ({ name: TACTIC[t.kind] ?? t.kind, value: t.count, label: String(t.count), detail: `${t.games} ${t.games === 1 ? "game" : "games"}` }))} />
              </Card>
            ))}
          </div>
        </>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        {(["white", "black"] as const).map((color) => (
          <Card key={color} title={`Openings as ${color}`} note="Score counts a win as 1 and a draw as a half. Accuracy shows how many analysed games it comes from.">
            <GroupTable rows={d.openings.filter((o) => o.color === color)} />
          </Card>
        ))}
        <Card title="By colour"><GroupTable rows={d.colors} /></Card>
        <Card title="By time control"><GroupTable rows={d.timeClasses} /></Card>
        <Card title="After the game before" note="Your score in games started within an hour of the last one.">
          <Bars rows={resultRows(d.afterResult)} />
        </Card>
        <Card title="By time of day" note="Your score, in your local time.">
          <Bars rows={resultRows(d.timeOfDay)} />
        </Card>
      </div>
      {d.style.length > 0 && (
        <Card title="How you play">
          <ul className="list-disc pl-5">{d.style.map((line) => <li key={line}>{line}</li>)}</ul>
        </Card>
      )}
    </div>
  );
}
