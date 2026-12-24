import { explainMove, parsePgn, type Judgement } from "@chess/core";
import { useQuery } from "@tanstack/react-query";
import { Chess } from "chess.js";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router";
import { LabelBadge } from "../components/LabelBadge.tsx";
import { PlayBoard } from "../components/PlayBoard.tsx";
import { api, type Analysis, type GameDetail, type ReviewMove } from "../lib/api.ts";
import { judge } from "../lib/engine.ts";
import { LABEL_STYLE } from "../lib/labels.ts";
import { play, prepareSound, soundFor } from "../lib/sound.ts";

/** Replay a game with your moves hidden, then compare. */
export function Guess() {
  const { id } = useParams();
  const game = useQuery({ queryKey: ["game", id], queryFn: () => api<GameDetail>(`/games/${id}`) });
  const analysis = useQuery({
    queryKey: ["analysis", Number(id)],
    queryFn: () => api<Analysis>(`/games/${id}/analysis`),
    refetchInterval: (q) => (q.state.data?.job && q.state.data.job.status !== "error" ? 1000 : false),
  });
  const asked = useRef(false);
  useEffect(() => {
    const d = analysis.data;
    if (!d || !analysis.isFetchedAfterMount || asked.current || d.review || d.job) return;
    asked.current = true;
    void api(`/games/${id}/analysis`, "POST", { depth: 14 }).then(() => analysis.refetch());
  }, [analysis, id]);

  const error = game.error ?? analysis.error;
  if (error) return <p role="alert" className="text-loss">{error.message}</p>;
  if (!game.data || !analysis.data?.review) {
    const failed = analysis.data?.job?.error;
    return <p className="text-muted">{failed ? `Analysis failed: ${failed}` : "Analysing the game first…"}</p>;
  }
  return <Rounds game={game.data} moves={analysis.data.review.moves} />;
}

const WRONG = new Set(["inaccuracy", "mistake", "blunder"]);

function Rounds({ game, moves }: { game: GameDetail; moves: ReviewMove[] }) {
  const { plies, startFen } = useMemo(() => parsePgn(game.pgn), [game.pgn]);
  // Your moves, leaving out opening theory and positions with no choice.
  const rounds = useMemo(
    () => moves.filter((m) => (m.fen.split(" ")[1] === "w") === (game.color === "white") && m.label !== "theory" && new Chess(m.fen).moves().length > 1),
    [moves, game.color],
  );
  const [at, setAt] = useState(0);
  const [guess, setGuess] = useState<{ uci: string; judged: Judgement | null } | null>(null);
  const [tally, setTally] = useState({ better: 0, same: 0, worse: 0 });
  const [error, setError] = useState<string | null>(null);
  useEffect(prepareSound, []);
  const round = rounds[at];

  if (!round) {
    return (
      <div className="mx-auto max-w-md rounded-2xl bg-panel p-6 text-center">
        <h1 className="text-2xl font-bold">{rounds.length ? "That was the whole game" : "Nothing to guess in this game"}</h1>
        {rounds.length > 0 && (
          <p className="mt-2 text-muted">
            Out of {rounds.length} moves, you found a better one {tally.better} times, matched your game {tally.same} times
            and did worse {tally.worse} times.
          </p>
        )}
        <Link to={`/games/${game.id}`} className="btn mt-4 inline-block">Back to the review</Link>
      </div>
    );
  }

  const san = (uci: string) => new Chess(round.fen).move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }).san;

  function choose(uci: string) {
    const current = round!;
    setGuess({ uci, judged: null });
    play(soundFor(san(uci)));
    const done = (judged: Judgement) => {
      setGuess({ uci, judged });
      const gain = current.pointsLost - judged.pointsLost;
      const result = uci === current.played || Math.abs(gain) <= 0.02 ? "same" : gain > 0 ? "better" : "worse";
      setTally((t) => ({ ...t, [result]: t[result] + 1 }));
    };
    // The saved review already knows the game's own move.
    if (uci === current.played) return done(current);
    const previous = current.ply ? new Chess(current.ply > 1 ? plies[current.ply - 2]!.fen : startFen).move(plies[current.ply - 1]!.san).lan : undefined;
    judge(current.fen, uci, previous).then(done, (e: Error) => {
      setError(e.message);
      setGuess(null);
    });
  }

  const shown = guess ? new Chess(round.fen) : null;
  if (shown) shown.move({ from: guess!.uci.slice(0, 2), to: guess!.uci.slice(2, 4), promotion: guess!.uci[4] });
  const lastBefore = round.ply ? plies[round.ply - 1]! : null;
  const judged = guess?.judged;

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,34rem)_1fr]">
      <div className="self-start">
        <PlayBoard
          fen={shown?.fen() ?? round.fen} orientation={game.color} movable={!guess}
          lastMove={guess ? guess.uci : lastBefore && lastBefore.from + lastBefore.to} onMove={choose}
          arrows={judged && round.best !== guess!.uci
            ? [{ startSquare: round.best.slice(0, 2), endSquare: round.best.slice(2, 4), color: "#5ab4e6" }] : []}
        />
      </div>
      <div className="flex flex-col gap-4">
        <Link to={`/games/${game.id}`} className="text-sm text-muted hover:text-ink">‹ Back to the review</Link>
        <div className="rounded-2xl bg-panel p-5">
          <h1 className="text-2xl font-bold">Guess the move</h1>
          <p className="text-muted">
            Against {game.opponent}. Move {Math.floor(round.ply / 2) + 1}, {at + 1} of {rounds.length}.
          </p>
          {!guess && <p className="mt-3 font-semibold">What would you play?</p>}
          {guess && !judged && <p className="mt-3">Checking {san(guess.uci)}…</p>}
          {error && <p role="alert" className="mt-2 text-sm text-loss">{error}</p>}
          {judged && (
            <div className="mt-4 flex flex-col gap-3" aria-live="polite">
              {([["You chose", judged], ["In the game", round]] as const).map(([title, m]) => (
                <p key={title} className="flex items-center gap-2">
                  <LabelBadge label={m.label} size={22} />
                  <span>
                    {title}: <b>{san(m.played)}</b>, <span style={{ color: LABEL_STYLE[m.label].color }}>{LABEL_STYLE[m.label].name.toLowerCase()}</span>
                  </span>
                </p>
              ))}
              {WRONG.has(judged.label) && <p className="text-sm">{explainMove(judged, game.color, round.ply)}</p>}
              {round.best !== guess!.uci && <p className="text-sm text-muted">The engine prefers {san(round.best)}.</p>}
              <button className="btn self-start" autoFocus onClick={() => { setAt(at + 1); setGuess(null); }}>
                {at + 1 < rounds.length ? "Next move" : "See the result"}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
