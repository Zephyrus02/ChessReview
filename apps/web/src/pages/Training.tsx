import type { TrainingSet, Weakness } from "@chess/core";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router";
import { AccountHeading } from "../components/AccountHeading.tsx";
import { Drill } from "../components/Drill.tsx";
import { api } from "../lib/api.ts";
import { useAccount } from "../lib/useAccount.ts";

function Trend({ trend }: { trend: Weakness["trend"] }) {
  if (!trend) return null;
  const change = trend.recent - trend.earlier;
  const word = Math.abs(change) < 0.15 ? "About the same" : change < 0 ? "Happening less" : "Happening more";
  return (
    <p className="text-sm text-muted">
      {word} lately: {trend.recent.toFixed(1)} a game in your last 10 analysed, {trend.earlier.toFixed(1)} before.
    </p>
  );
}

export function Training() {
  const chosen = useAccount();
  const { account, accounts } = chosen;
  // Each visit and each "new set" is a fresh draw, which must not change under your hands.
  const [draw, setDraw] = useState(() => Date.now());
  const set = useQuery({
    queryKey: ["training", account?.id, draw],
    queryFn: () => api<TrainingSet>(`/accounts/${account!.id}/training`),
    enabled: !!account,
    staleTime: Infinity,
    gcTime: 0,
  });
  const [at, setAt] = useState<number | null>(null);
  const [score, setScore] = useState<boolean[]>([]);
  const [rating, setRating] = useState<number | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  if (accounts.data && !account) return <p className="text-muted">Add a username on the <Link to="/" className="underline">games page</Link> first.</p>;
  if (set.error) return <p role="alert" className="text-loss">{set.error.message}</p>;
  if (!set.data) return <p className="text-muted">Picking puzzles for you…</p>;
  const d = set.data;
  const level = rating ?? d.rating;
  const item = at === null ? undefined : d.items[at];

  function done(solved: boolean) {
    setScore((s) => [...s, solved]);
    api<{ rating: number }>(`/accounts/${account!.id}/training`, "POST", { puzzleId: item!.id, kind: item!.kind, solved, rating: d.rating })
      .then((r) => setRating(r.rating), (e: Error) => setFailed(`Result not saved: ${e.message}`));
  }
  const restart = () => {
    setAt(null);
    setScore([]);
    setDraw(Date.now());
  };
  const finished = at !== null && at >= d.items.length;

  // During a set the board gets the room, so the heading moves into the panel beside it.
  if (item) {
    return (
      <Drill
        key={item.id + item.kind} item={item} onDone={done} onNext={() => setAt(at! + 1)} last={at! + 1 === d.items.length}
        header={
          <div>
            <h1 className="text-2xl font-bold">Training</h1>
            <p className="text-muted">
              Puzzle level {level}. Puzzle {at! + 1} of {d.items.length}, {score.filter(Boolean).length} solved.
            </p>
            {failed && <p role="alert" className="text-sm text-loss">{failed}</p>}
          </div>
        }
        footer={<button className="btn-plain self-start" onClick={restart}>Leave this set</button>}
      />
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-[70rem] flex-col gap-5 py-4">
      <AccountHeading title="Training" {...chosen} />
      <p className="text-muted">
        Puzzle level {level}.
      </p>
      {failed && <p role="alert" className="text-sm text-loss">{failed}</p>}

      {!d.ready ? (
        <div className="rounded-2xl bg-panel p-6">
          <p className="font-semibold">The puzzle collection is not set up yet.</p>
          <p className="text-muted">In the project folder, run <code className="rounded bg-ground px-1.5">npm run puzzles</code> once, then reload.</p>
        </div>
      ) : finished ? (
        <div className="rounded-2xl bg-panel p-6">
          <p className="font-display text-3xl font-bold">{score.filter(Boolean).length} of {d.items.length} solved</p>
          <p className="text-muted">The ones you missed come back tomorrow.</p>
          <button className="btn mt-4" onClick={restart}>New set</button>
        </div>
      ) : (
        <>
          <div className="rounded-2xl bg-panel p-6">
            <h2 className="text-lg font-semibold">
              {d.weaknesses.length ? "Today's set is built around these" : "A starter set"}
            </h2>
            {d.weaknesses.length === 0 && (
              <p className="text-muted">
                With more <Link to="/" className="underline">analysed games</Link> ({d.analysedGames} so far), sets follow your own habits.
              </p>
            )}
            <ul className="my-3 flex flex-col gap-2">
              {d.weaknesses.map((w) => (
                <li key={w.id}>
                  <p className="font-medium">{w.title}</p>
                  <p className="text-sm text-muted">{w.detail}</p>
                  <Trend trend={w.trend} />
                </li>
              ))}
            </ul>
            <p className="mb-4 text-sm text-muted">
              Puzzles come from other players' games, never yours. You are not told the theme until you have answered.
            </p>
            <button className="btn" disabled={!d.items.length} onClick={() => setAt(0)}>Start {d.items.length} puzzles</button>
          </div>
          {d.tried > 0 && <p className="text-sm text-muted">{d.solved} of {d.tried} puzzles solved so far.</p>}
        </>
      )}
    </div>
  );
}
