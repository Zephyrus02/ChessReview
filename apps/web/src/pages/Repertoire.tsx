import type { RepertoirePosition } from "@chess/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Chess } from "chess.js";
import { useState } from "react";
import { Chessboard } from "react-chessboard";
import { Link } from "react-router";
import { AccountHeading } from "../components/AccountHeading.tsx";
import { MiniBoard } from "../components/MiniBoard.tsx";
import { api } from "../lib/api.ts";
import { play, soundFor } from "../lib/sound.ts";
import { useAccount } from "../lib/useAccount.ts";

const keyOf = (p: RepertoirePosition) => `${p.color} ${p.fen}`;
const line = (path: string[]) =>
  path.length ? path.map((san, i) => (i % 2 ? san : `${i / 2 + 1}. ${san}`)).join(" ") : "Starting position";

export function Repertoire() {
  const chosen = useAccount();
  const { account, accounts } = chosen;
  const client = useQueryClient();
  const positions = useQuery({
    queryKey: ["repertoire", account?.id],
    queryFn: () => api<RepertoirePosition[]>(`/accounts/${account!.id}/repertoire`),
    enabled: !!account,
  });
  const refresh = () => client.invalidateQueries({ queryKey: ["repertoire"] });
  const choose = useMutation({
    mutationFn: (body: { fen: string; move: string }) => api(`/accounts/${account!.id}/repertoire`, "PUT", body),
    onSuccess: refresh,
  });
  const report = useMutation({
    mutationFn: (body: { fen: string; correct: boolean }) => api(`/accounts/${account!.id}/repertoire/review`, "POST", body),
  });

  const [selected, setSelected] = useState<string | null>(null);
  const [color, setColor] = useState<"white" | "black">("white");
  const [drill, setDrill] = useState<RepertoirePosition[] | null>(null);
  const [answer, setAnswer] = useState<{ correct: boolean; fen: string } | null>(null);

  if (accounts.data && !account) return <p className="text-muted">Add a username on the <Link to="/" className="underline">games page</Link> first.</p>;
  if (positions.error) return <p role="alert" className="text-loss">{positions.error.message}</p>;
  if (!positions.data) return <p className="text-muted">Going through your openings…</p>;

  const all = positions.data;
  // Compared with when the list arrived, so a move chosen a moment ago counts as due.
  const due = all.filter((p) => p.chosen && p.chosen.nextDue <= positions.dataUpdatedAt);
  const shownList = all.filter((p) => p.color === color);
  const current = drill ? drill[0] : shownList.find((p) => keyOf(p) === selected) ?? shownList[0];

  /** Plays a move on the board: a drill answer, or your choice for this position. */
  function attempt(from: string, to: string) {
    if (!current || answer) return false;
    const chess = new Chess(current.fen);
    let made;
    try {
      made = chess.move({ from, to, promotion: "q" });
    } catch {
      return false;
    }
    play(soundFor(made.san));
    if (drill) {
      const correct = made.lan === current.chosen!.uci;
      report.mutate({ fen: current.fen, correct });
      setAnswer({ correct, fen: chess.fen() });
    } else {
      choose.mutate({ fen: current.fen, move: made.lan });
    }
    return true;
  }

  const nextDrill = () => {
    const rest = drill!.slice(1);
    setAnswer(null);
    setDrill(rest.length ? rest : null);
    if (!rest.length) void refresh();
  };

  const arrows = !drill && current?.chosen
    ? [{ startSquare: current.chosen.uci.slice(0, 2), endSquare: current.chosen.uci.slice(2, 4), color: "#f2a63b" }]
    : [];

  return (
    <div className="flex flex-col gap-4">
      <AccountHeading title="Openings" {...chosen} />
      <p className="text-muted">
        The positions you reach most often. Pick the move you want to play in each, by choosing it from the list or moving the piece,
        and then drill them until they stick.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        {drill ? (
          <>
            <span className="font-semibold">{drill.length} to go</span>
            <button className="btn-plain" onClick={() => { setDrill(null); setAnswer(null); void refresh(); }}>Stop drilling</button>
          </>
        ) : (
          <>
            <div role="group" aria-label="Colour" className="flex rounded-lg bg-panel p-1">
              {(["white", "black"] as const).map((c) => (
                <button key={c} aria-pressed={color === c} onClick={() => setColor(c)}
                  className="cursor-pointer rounded-md px-3 py-1.5 text-sm font-medium text-muted capitalize aria-pressed:bg-raised aria-pressed:text-ink">
                  As {c}
                </button>
              ))}
            </div>
            <button className="btn" disabled={!due.length} onClick={() => setDrill(due)}>
              {due.length ? `Drill ${due.length} due` : all.some((p) => p.chosen) ? "Nothing due today" : "Choose a move to start drilling"}
            </button>
          </>
        )}
      </div>

      {!current ? (
        <p className="rounded-2xl bg-panel p-8 text-center text-muted">No position has come up four times yet. Import more games.</p>
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,32rem)_1fr]">
          <div className="self-start">
            <Chessboard
              options={{
                position: answer?.fen ?? current.fen,
                boardOrientation: current.color,
                arrows,
                allowDrawingArrows: false,
                darkSquareStyle: { backgroundColor: "#739552" },
                lightSquareStyle: { backgroundColor: "#ebecd0" },
                onPieceDrop: ({ sourceSquare, targetSquare }) => !!targetSquare && attempt(sourceSquare, targetSquare),
              }}
            />
          </div>

          <div className="flex flex-col gap-4">
            <p className="rounded-2xl bg-panel p-4 font-medium">{line(current.path)}</p>
            {drill ? (
              <div className="rounded-2xl bg-panel p-4" aria-live="polite">
                {!answer ? (
                  <p>Play your chosen move for {current.color}.</p>
                ) : (
                  <>
                    <p className={`font-semibold ${answer.correct ? "text-go" : "text-loss"}`}>
                      {answer.correct ? `Correct, ${current.chosen!.san}.` : `Not that one. Your move here is ${current.chosen!.san}.`}
                    </p>
                    <button className="btn mt-3" onClick={nextDrill} autoFocus>{drill.length > 1 ? "Next position" : "Finish"}</button>
                  </>
                )}
              </div>
            ) : (
              <div className="rounded-2xl bg-panel p-4">
                <p className="mb-2 text-sm text-muted">
                  Reached {current.times} times.{current.chosen ? ` Learning ${current.chosen.san}.` : " No move chosen yet."}
                </p>
                <table className="w-full text-sm">
                  <thead className="text-left text-muted">
                    <tr><th className="font-medium">You played</th><th className="font-medium">Times</th><th className="font-medium">Score</th><th /></tr>
                  </thead>
                  <tbody className="tabular-nums">
                    {current.yours.map((m) => (
                      <tr key={m.uci} className="border-t border-line">
                        <td className="py-1.5 font-semibold">{m.san} {!m.book && <span className="font-normal text-muted">off book</span>}</td>
                        <td>{m.times}</td>
                        <td>{Math.round(m.score * 100)}%</td>
                        <td className="text-right">
                          <button className="btn-plain py-1" disabled={current.chosen?.uci === m.uci} onClick={() => choose.mutate({ fen: current.fen, move: m.uci })}>
                            {current.chosen?.uci === m.uci ? "Chosen" : "Learn this"}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {current.book.length > 0 && (
                  <>
                    <p className="mt-4 mb-2 text-sm text-muted">Book moves here</p>
                    <div className="flex flex-wrap gap-2">
                      {current.book.map((m) => (
                        <button key={m.uci} className="btn-plain py-1 aria-pressed:bg-go-deep" aria-pressed={current.chosen?.uci === m.uci}
                          onClick={() => choose.mutate({ fen: current.fen, move: m.uci })}>
                          {m.san}
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </div>
            )}
            {!drill && (
              <ul className="grid max-h-96 grid-cols-3 gap-2 overflow-y-auto sm:grid-cols-4">
                {shownList.map((p) => (
                  <li key={keyOf(p)}>
                    <button onClick={() => setSelected(keyOf(p))} aria-current={p === current} aria-label={`${line(p.path)}, reached ${p.times} times`}
                      className="w-full cursor-pointer rounded-lg border-2 border-transparent bg-panel p-1.5 aria-[current=true]:border-go">
                      <MiniBoard fen={p.fen} flipped={p.color === "black"} />
                      <span className="mt-1 block text-xs text-muted">{p.times} times{p.chosen ? `, ${p.chosen.san}` : ""}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
