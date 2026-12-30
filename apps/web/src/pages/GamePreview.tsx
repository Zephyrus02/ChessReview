import {
  addMove, checkPlan, explainInDetail, explainMove, findThreat, formatEval, keyMoments, parsePgn, positionId, reasonFor, scoreAtRating,
  storedLines, toggleMark,
  type ArrowKind, type Cursor, type Judgement, type Label, type PlanResult,
} from "@chess/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Chess, type Square } from "chess.js";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Chessboard } from "react-chessboard";
import { Link, useParams, useSearchParams } from "react-router";
import { AnalyseControls } from "../components/AnalyseControls.tsx";
import { Coach } from "../components/Coach.tsx";
import { EvalBar } from "../components/EvalBar.tsx";
import { EvalGraph } from "../components/EvalGraph.tsx";
import { LabelBadge } from "../components/LabelBadge.tsx";
import { MoveList } from "../components/MoveList.tsx";
import { NoteBox } from "../components/NoteBox.tsx";
import { PlayerBar } from "../components/PlayerBar.tsx";
import { ReviewSummary } from "../components/ReviewSummary.tsx";
import { api, type Analysis, type GameDetail } from "../lib/api.ts";
import { boardTheme } from "../lib/board.ts";
import { parseTimeControl, timeSpent } from "../lib/clocks.ts";
import { judge, search } from "../lib/engine.ts";
import { toSan } from "../lib/lines.ts";
import { material } from "../lib/material.ts";
import { play, prepareSound, setSound, soundFor, soundOn } from "../lib/sound.ts";
import { useStudy } from "../lib/useStudy.ts";

export function GamePreview() {
  const { id } = useParams();
  const game = useQuery({ queryKey: ["game", id], queryFn: () => api<GameDetail>(`/games/${id}`) });
  if (game.isPending) return <p className="text-muted">Loading…</p>;
  if (game.error) return <p role="alert" className="text-loss">{game.error.message}</p>;
  return <Viewer key={game.data.id} game={game.data} />;
}

const LAST = { backgroundColor: "rgba(255, 255, 51, 0.45)" };
const COLOR = { mine: "#f2a63b", theirs: "#e0453c", engine: "#5ab4e6", threat: "#a05ad6" };
const VERDICT = {
  works: { title: "The plan works", color: "#46751f" },
  "only-if": { title: "Works only if they cooperate", color: "#8a6100" },
  fails: { title: "The plan fails", color: "#b3261e" },
  invalid: { title: "No plan to check", color: "#5c564d" },
};
const VERDICT_OF: Record<Label, string> = {
  brilliant: "is brilliant", critical: "is critical", best: "is best", excellent: "is excellent", okay: "is okay",
  inaccuracy: "is an inaccuracy", mistake: "is a mistake", blunder: "is a blunder", theory: "is a book move",
};

function Viewer({ game }: { game: GameDetail }) {
  const { plies, startFen } = useMemo(() => parsePgn(game.pgn), [game.pgn]);
  const spent = useMemo(() => timeSpent(plies.map((p) => p.clock), game.timeControl), [plies, game.timeControl]);
  const { study, ready, update, error: studyError } = useStudy(game.id);

  // Links from the insights page open a game at the move in question.
  const [query] = useSearchParams();
  const [ply, setPly] = useState(() => Math.max(0, Number(query.get("ply")) || 0));
  const [cursor, setCursor] = useState<Cursor | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [flipped, setFlipped] = useState(game.color === "black");
  const [playing, setPlaying] = useState(false);
  const [sound, setSoundState] = useState(soundOn());
  const [tab, setTab] = useState<"moves" | "summary">("moves");
  const [drawWith, setDrawWith] = useState<ArrowKind | null>(null);
  const [drawFrom, setDrawFrom] = useState<string | null>(null);
  const [retrying, setRetrying] = useState(false);

  // Saved review.
  const queryClient = useQueryClient();
  const key = ["analysis", game.id];
  const analysis = useQuery({
    queryKey: key,
    queryFn: () => api<Analysis>(`/games/${game.id}/analysis`),
    refetchInterval: (q) => (q.state.data?.job && q.state.data.job.status !== "error" ? 1000 : false),
  });
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: key });
    void queryClient.invalidateQueries({ queryKey: ["games"] });
  };
  const start = useMutation({
    mutationFn: (depth: number) => api(`/games/${game.id}/analysis`, "POST", { depth }),
    onSuccess: refresh,
  });
  const cancel = useMutation({ mutationFn: () => api(`/games/${game.id}/analysis/job`, "DELETE"), onSuccess: refresh });
  const review = analysis.data?.review ?? null;

  // A game without a review gets a quick one as soon as it is opened, once per visit so that
  // cancelling sticks. A game already waiting in a bulk run is moved to the front.
  const autoStarted = useRef(false);
  useEffect(() => {
    const saved = analysis.data;
    if (!saved || !analysis.isFetchedAfterMount || autoStarted.current) return;
    autoStarted.current = true;
    if (!saved.review && (!saved.job || saved.job.status === "queued")) start.mutate(14);
  }, [analysis.data, analysis.isFetchedAfterMount]); // eslint-disable-line react-hooks/exhaustive-deps

  // The position on screen: in the game, or some way into a side line.
  const variation = cursor ? study.variations[cursor.line] : undefined;
  const base = variation ? variation.from : ply;
  const baseFen = base ? plies[base - 1]!.fen : startFen;
  const tried = useMemo(() => {
    const chess = new Chess(baseFen);
    return (variation?.moves.slice(0, cursor!.length) ?? []).map((uci) => {
      const before = chess.fen();
      const move = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
      return { uci, san: move.san, from: move.from, to: move.to, before, fen: chess.fen() };
    });
  }, [baseFen, variation, cursor]);
  const lastTried = tried.at(-1);
  const onGame = !lastTried;
  const shownMove = lastTried ?? plies[ply - 1];
  const fen = shownMove?.fen ?? startFen;
  const position = useMemo(() => new Chess(fen), [fen]);
  const spot = positionId(fen);

  // The follow-up being played out: where it starts, and how many of its moves are on the board.
  const [replay, setReplay] = useState<{ spot: string; step: number } | null>(null);

  const reset = () => {
    setSelected(null);
    setDrawFrom(null);
    setRetrying(false);
    setReplay(null);
  };
  const go = useCallback((n: number) => {
    setPly(Math.max(0, Math.min(plies.length, n)));
    setCursor(null);
    reset();
  }, [plies.length]);
  const goSide = (next: Cursor) => {
    setPly(study.variations[next.line]!.from);
    setCursor(next);
    setPlaying(false);
    reset();
  };

  const forward = useCallback(() => {
    if (cursor) {
      const length = study.variations[cursor.line]?.moves.length ?? 0;
      if (cursor.length < length) setCursor({ ...cursor, length: cursor.length + 1 });
      return setPlaying(false);
    }
    if (ply >= plies.length) return setPlaying(false);
    go(ply + 1);
  }, [cursor, study, ply, plies, go]);

  const back = () => {
    reset();
    if (cursor) setCursor(cursor.length > 1 ? { ...cursor, length: cursor.length - 1 } : null);
    else go(ply - 1);
  };

  useEffect(() => {
    if (!playing) return;
    const timer = setTimeout(forward, 900);
    return () => clearTimeout(timer);
  }, [playing, forward]);

  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  keys.current = (e) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.metaKey || e.ctrlKey) return;
    const actions: Record<string, () => void> = {
      ArrowLeft: back, ArrowRight: forward, Home: () => go(0), End: () => go(plies.length),
      f: () => setFlipped((v) => !v), " ": () => setPlaying((v) => !v),
    };
    const action = actions[e.key];
    // Space on a focused button should press that button.
    if (!action || (e.key === " " && e.target instanceof HTMLButtonElement)) return;
    e.preventDefault();
    action();
  };
  useEffect(() => {
    const listener = (e: KeyboardEvent) => keys.current(e);
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);

  /** Play a move of your own from the position on screen. Pawns promote to a queen. */
  function tryMove(from: string, to: string): boolean {
    if (!ready) return false;
    const chess = new Chess(fen);
    let move;
    try {
      move = chess.move({ from, to, promotion: "q" });
    } catch {
      return false; // not a legal move
    }
    reset();
    setPlaying(false);
    // Playing the game's own next move just follows the game.
    if (!cursor && plies[ply]?.fen === chess.fen()) {
      go(ply + 1);
      return true;
    }
    const next = addMove(study.variations, cursor, ply, move.lan);
    update((s) => ({ ...s, variations: next.variations }));
    setCursor(next.cursor);
    return true;
  }

  // Ratings for tried moves, worked out in the browser as they are visited.
  const [rated, setRated] = useState<Record<string, Judgement>>({});
  const [engineError, setEngineError] = useState<string | null>(null);
  const ratingKey = (before: string, uci: string) => `${positionId(before)} ${uci}`;
  useEffect(() => {
    // The move on screen first, then the rest of the saved side lines, one at a time.
    type Waiting = { before: string; uci: string; previous?: string };
    const gameMove = (at: number) => (at ? new Chess(at > 1 ? plies[at - 2]!.fen : startFen).move(plies[at - 1]!.san).lan : undefined);
    const waiting: Waiting[] = lastTried
      ? [{ before: lastTried.before, uci: lastTried.uci, previous: tried.at(-2)?.uci ?? gameMove(base) }]
      : [];
    for (const v of study.variations) {
      const chess = new Chess(v.from ? plies[v.from - 1]!.fen : startFen);
      for (const [i, uci] of v.moves.entries()) {
        waiting.push({ before: chess.fen(), uci, previous: v.moves[i - 1] ?? gameMove(v.from) });
        chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
      }
    }
    const next = waiting.find((m) => !rated[ratingKey(m.before, m.uci)]);
    if (!next || engineError) return;
    let current = true;
    judge(next.before, next.uci, next.previous).then(
      (result) => current && setRated((all) => ({ ...all, [ratingKey(next.before, next.uci)]: result })),
      (e: Error) => current && setEngineError(e.message),
    );
    return () => { current = false; };
  }, [lastTried?.before, lastTried?.uci, study, rated, engineError]); // eslint-disable-line react-hooks/exhaustive-deps

  const triedLabel = (line: number, index: number): Label | undefined => {
    const v = study.variations[line]!;
    const chess = new Chess(v.from ? plies[v.from - 1]!.fen : startFen);
    for (const [i, uci] of v.moves.entries()) {
      if (i === index) return rated[ratingKey(chess.fen(), uci)]?.label;
      chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    }
  };

  const judgement: Judgement | undefined = lastTried
    ? rated[ratingKey(lastTried.before, lastTried.uci)]
    : review?.moves[ply - 1];

  // Engine lines for the position on screen: from the saved review, or worked out on request.
  const savedLines = onGame && review ? (review.moves[ply]?.lines ?? review.finalLines) : null;
  const [revealed, setRevealed] = useState<string | null>(null);
  const [alwaysShow, setAlwaysShow] = useState(true);
  // Kept hidden while trying moves, so it does not give the answer away.
  const showBest = onGame && !retrying && review ? alwaysShow : revealed === spot;
  const live = useQuery({
    queryKey: ["live", spot],
    queryFn: async () => storedLines(await search(fen), fen),
    enabled: showBest && !savedLines && !position.isGameOver(),
    staleTime: Infinity,
    retry: false,
  });
  const lines = savedLines ?? live.data ?? [];
  const best = lines[0];
  const toggleBest = () => {
    if (onGame && !retrying && review) setAlwaysShow(!alwaysShow);
    else setRevealed(revealed === spot ? null : spot);
  };

  const evaluation = lastTried ? (judgement?.after ?? null) : review ? (judgement?.after ?? savedLines?.[0] ?? null) : null;

  // Arrows and marked squares, kept per position.
  const drawing = study.drawings[spot];
  const mark = (from: string, to: string, kind: ArrowKind) => {
    setPlan(null);
    update((s) => ({ ...s, drawings: { ...s.drawings, [spot]: toggleMark(s.drawings[spot], from, to, kind) } }));
  };
  const clearMarks = () => {
    setPlan(null);
    update((s) => {
      const { [spot]: _removed, ...drawings } = s.drawings;
      return { ...s, drawings };
    });
  };
  const rightStart = useRef<string | null>(null);

  // Check my plan.
  const [plan, setPlan] = useState<{ spot: string; result: PlanResult } | null>(null);
  const planArrows = drawing?.arrows.filter((a) => a.kind === "mine") ?? [];
  const check = useMutation({
    mutationFn: async () => ({
      spot,
      result: await checkPlan(fen, planArrows, drawing?.arrows.filter((a) => a.kind === "theirs") ?? [], search),
    }),
    onSuccess: setPlan,
    onError: (e: Error) => setEngineError(e.message),
  });
  const planResult = plan?.spot === spot ? plan.result : null;

  const heard = useRef(fen);
  useEffect(prepareSound, []);
  // One sound whenever the position changes, however the user got there.
  useEffect(() => {
    if (heard.current === fen) return;
    heard.current = fen;
    if (!shownMove) return play("move");
    play(soundFor(shownMove.san));
    if (onGame && ply === plies.length) {
      play(game.outcome === "win" ? "victory" : game.outcome === "loss" ? "defeat" : "draw", 0.6);
    }
  }, [fen]); // eslint-disable-line react-hooks/exhaustive-deps

  // What the other side threatens here.
  const [threatsOn, setThreatsOn] = useState(false);
  const threat = useQuery({
    queryKey: ["threat", spot],
    queryFn: () => findThreat(fen, search),
    enabled: threatsOn,
    staleTime: Infinity,
    retry: false,
  });

  // The long explanation takes over the lower part of the panel until it is closed.
  const [explaining, setExplaining] = useState(false);

  // The engine's continuation after the move on screen, on request.
  const [followed, setFollowed] = useState<string | null>(null);
  const followUp = followed === spot && judgement?.reply?.length ? judgement.reply : null;

  // Playing it moves the pieces on the board only: the comment and the game stay where they are.
  const line = useMemo(() => {
    if (!followUp) return [];
    const chess = new Chess(fen);
    return followUp.slice(0, 6).map((uci) => {
      const move = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
      return { san: move.san, from: move.from, to: move.to, fen: chess.fen() };
    });
  }, [fen, followUp]);
  const step = replay?.spot === spot && line.length ? replay.step : null;
  const previewMove = step ? line[step - 1] : undefined;
  const boardFen = previewMove?.fen ?? fen;
  useEffect(() => {
    if (step === null || step >= line.length) return;
    const timer = setTimeout(() => {
      play(soundFor(line[step]!.san));
      setReplay({ spot, step: step + 1 });
    }, step ? 1000 : 400);
    return () => clearTimeout(timer);
  }, [step, line, spot]);
  const playFollowUp = () => {
    setPlaying(false);
    setSelected(null);
    setDrawFrom(null);
    setReplay({ spot, step: 0 });
  };

  const targets = selected ? position.moves({ square: selected as Square, verbose: true }) : [];
  const squareStyles: Record<string, React.CSSProperties> = {};
  if (shownMove) squareStyles[shownMove.from] = squareStyles[shownMove.to] = LAST;
  if (selected) squareStyles[selected] = LAST;
  for (const t of targets) {
    squareStyles[t.to] = {
      ...squareStyles[t.to],
      backgroundImage: t.captured
        ? "radial-gradient(circle, transparent 62%, rgba(0,0,0,.25) 64%)"
        : "radial-gradient(circle, rgba(0,0,0,.25) 22%, transparent 24%)",
    };
  }
  for (const square of drawing?.squares ?? []) squareStyles[square] = { ...squareStyles[square], boxShadow: "inset 0 0 0 100px rgba(235,97,80,.8)" };
  if (drawFrom) squareStyles[drawFrom] = { ...squareStyles[drawFrom], boxShadow: `inset 0 0 0 4px ${COLOR[drawWith!]}` };

  const arrows = (drawing?.arrows ?? []).map((a) => ({ startSquare: a.from, endSquare: a.to, color: COLOR[a.kind] }));
  const bestUci = showBest ? best?.moves[0] : undefined;
  const threatUci = threatsOn ? threat.data?.uci : undefined;
  if (threatUci && !arrows.some((a) => a.startSquare + a.endSquare === threatUci.slice(0, 4))) {
    arrows.push({ startSquare: threatUci.slice(0, 2), endSquare: threatUci.slice(2, 4), color: COLOR.threat });
  }
  if (followUp) arrows.push({ startSquare: followUp[0]!.slice(0, 2), endSquare: followUp[0]!.slice(2, 4), color: COLOR.theirs });
  if (bestUci && !arrows.some((a) => a.startSquare + a.endSquare === bestUci.slice(0, 4))) {
    arrows.push({ startSquare: bestUci.slice(0, 2), endSquare: bestUci.slice(2, 4), color: COLOR.engine });
  }

  const { takenByWhite, takenByBlack, lead } = material(fen);
  const startClock = parseTimeControl(game.timeControl)?.base ?? null;
  const clockFor = (side: 0 | 1) => {
    for (let i = ply - 1; i >= 0; i--) if (i % 2 === side) return plies[i]!.clock ?? startClock;
    return startClock;
  };
  const me = { name: game.username, rating: game.userRating };
  const them = { name: game.opponent, rating: game.opponentRating };
  const bar = (white: boolean) => (
    <PlayerBar
      {...(white === (game.color === "white") ? me : them)}
      captured={white ? takenByWhite : takenByBlack}
      lead={white ? lead : -lead}
      clock={clockFor(white ? 0 : 1)}
      toMove={position.turn() === (white ? "w" : "b")}
    />
  );

  const comment = judgement && shownMove
    ? { label: judgement.label, text: explainMove(judgement, game.color, base + tried.length - 1) }
    : null;

  // A short tour of the moves that decided the game.
  const moments = useMemo(() => (review ? keyMoments(review.moves) : []), [review]);
  const moment = onGame ? moments.indexOf(ply - 1) : -1;
  const toMoment = (step: 1 | -1) => {
    const next = step > 0 ? moments.find((m) => m + 1 > ply) ?? moments[0] : [...moments].reverse().find((m) => m + 1 < ply) ?? moments.at(-1);
    if (next === undefined) return;
    setPlaying(false);
    setTab("moves");
    go(next + 1);
  };

  const cp = evaluation?.cp;
  const atRating = cp != null ? scoreAtRating(cp, game.userRating) : null;
  const myShare = atRating === null ? null : game.color === "white" ? atRating : 1 - atRating;

  // The badge sits on the corner of the square the piece moved to.
  let badge: React.CSSProperties | null = null;
  if (judgement && shownMove) {
    const file = shownMove.to.charCodeAt(0) - 97;
    const rank = Number(shownMove.to[1]) - 1;
    badge = { left: `${((flipped ? 7 - file : file) + 1) * 12.5}%`, top: `${(flipped ? rank : 7 - rank) * 12.5}%` };
  }

  /** Jump to this side's next move with the label, going round to the start. */
  const find = (label: Label, white: boolean) => {
    const matches = review!.moves.filter((m) => m.label === label && (m.fen.split(" ")[1] === "w") === white);
    const next = matches.find((m) => m.ply + 1 > ply) ?? matches[0];
    if (next) go(next.ply + 1);
  };

  const detail = explaining && comment && judgement && !retrying && !planResult
    ? explainInDetail(judgement, game.color, base + tried.length - 1, onGame ? spent[ply - 1] : null)
    : null;

  const canRetry = onGame && !retrying && comment && ["inaccuracy", "mistake", "blunder"].includes(comment.label);
  const analysing = !!analysis.data?.job && analysis.data.job.status !== "error";
  const showBar = !!review || !onGame;
  const problem = analysis.error?.message ?? start.error?.message ?? cancel.error?.message ?? studyError ?? engineError;
  const bubbleButton = "cursor-pointer rounded-lg px-3 py-1.5 font-semibold";
  const tool = "btn-plain min-h-12 px-1.5 text-sm leading-tight aria-pressed:bg-go-deep aria-pressed:text-white";

  return (
    <div
      className="grid grid-cols-1 gap-4 lg:grid-cols-[auto_minmax(22rem,34rem)] lg:justify-center"
      // The board is as large as the window height allows, leaving room for the panel.
      style={{ "--board": "min(100dvh - 11.75rem, 100vw - 29rem)" } as React.CSSProperties}
    >
      <div className="mx-auto w-full min-w-0 self-start lg:w-[calc(max(var(--board),20rem)+2.25rem)]">
        {bar(flipped)}
        <div className="flex gap-2">
          {/* The space is kept when there is no evaluation, so the board does not jump. */}
          <div className={`flex ${showBar ? "" : "invisible"}`}><EvalBar value={evaluation} flipped={flipped} /></div>
          <div className="relative min-w-0 flex-1 self-start" onContextMenu={(e) => e.preventDefault()}>
            <Chessboard
              options={{
                ...boardTheme,
                position: boardFen,
                boardOrientation: flipped ? "black" : "white",
                squareStyles: step === null ? squareStyles : previewMove ? { [previewMove.from]: LAST, [previewMove.to]: LAST } : {},
                arrows: step === null ? arrows : [],
                allowDrawingArrows: false, // arrows are drawn below, so they can be saved
                allowDragging: !drawWith && step === null,
                onSquareMouseDown: ({ square }, e) => { if (e.button === 2) rightStart.current = square; },
                onSquareMouseUp: ({ square }, e) => {
                  if (e.button !== 2 || !rightStart.current || step !== null) return;
                  mark(rightStart.current, square, e.shiftKey || e.ctrlKey ? "theirs" : "mine");
                  rightStart.current = null;
                },
                onPieceDrop: ({ sourceSquare, targetSquare }) => !!targetSquare && tryMove(sourceSquare, targetSquare),
                onPieceDrag: ({ square }) => setSelected(square),
                onSquareClick: ({ square }) => {
                  if (step !== null) return;
                  if (drawWith) {
                    if (!drawFrom) return setDrawFrom(square);
                    mark(drawFrom, square, drawWith);
                    return setDrawFrom(null);
                  }
                  if (selected && targets.some((t) => t.to === square)) tryMove(selected, square);
                  else setSelected(position.get(square as Square)?.color === position.turn() ? square : null);
                },
              }}
            />
            {badge && judgement && step === null && (
              <span className="pointer-events-none absolute z-20 -translate-1/2" style={badge}>
                <LabelBadge label={judgement.label} size={28} />
              </span>
            )}
          </div>
        </div>
        {bar(!flipped)}
      </div>

      {/* h-0 with min-h-full: exactly as tall as the board column, with the move list filling it. */}
      <aside className="flex min-w-0 flex-col overflow-x-hidden overflow-y-auto rounded-2xl bg-panel lg:h-0 lg:min-h-full">
        <div className="border-b border-line px-4 py-2 tall:py-3">
          <div className="flex gap-3 text-sm text-muted">
            <Link to="/" className="mr-auto hover:text-ink">‹ All games</Link>
            <Link to={`/games/${game.id}/guess`} className="underline hover:text-ink">Guess my moves</Link>
            {!position.isGameOver() && (
              <Link to={`/play?${new URLSearchParams({ fen, game: String(game.id), rating: String(game.userRating) })}`} className="underline hover:text-ink">
                Play from here
              </Link>
            )}
          </div>
          <h1 className="truncate text-base font-bold tall:mt-1 tall:text-xl">{game.opening ?? "Unknown opening"}</h1>
          <p className="hidden text-sm text-muted tall:block">
            {new Date(game.endTime * 1000).toLocaleDateString(undefined, { dateStyle: "long" })}, {game.timeClass}.{" "}
            <a className="underline hover:text-ink" href={game.url} target="_blank" rel="noreferrer">Open on Chess.com</a>
          </p>
        </div>

        <div className="shrink-0 border-b border-line px-3 py-2">
          <Coach
            actions={comment && !planResult && !retrying && (
              <>
                {followUp && (
                  <p className="w-full text-[#a8261f]">
                    Follow-up:{" "}
                    {line.map((move, i) => (
                      <span key={i} className={step === i + 1 ? "rounded bg-[#a8261f] px-1 font-bold text-white" : undefined}>{move.san} </span>
                    ))}
                  </p>
                )}
                {followUp && (
                  <button className={`${bubbleButton} bg-go text-white hover:bg-go-deep`} onClick={step !== null && step < line.length ? () => setReplay(null) : playFollowUp}>
                    {step === null ? "▶ Play follow-up" : step < line.length ? "■ Stop" : "↻ Play again"}
                  </button>
                )}
                {step !== null && step === line.length && (
                  <button className={`${bubbleButton} bg-ground/8 hover:bg-ground/15`} onClick={() => setReplay(null)}>Back to position</button>
                )}
                {!!judgement?.reply?.length && (
                  <button
                    className={`${bubbleButton} bg-ground/8 hover:bg-ground/15`}
                    onClick={() => { setReplay(null); setFollowed(followUp ? null : spot); }}
                  >
                    {followUp ? "Hide follow-up" : "Show follow-up"}
                  </button>
                )}
                <button
                  className={`${bubbleButton} bg-ground/8 hover:bg-ground/15 aria-pressed:bg-ground aria-pressed:text-white`}
                  aria-pressed={explaining} onClick={() => setExplaining(!explaining)}
                >
                  Explain
                </button>
              </>
            )}
          >
            {planResult ? (
              <div>
                <p className="flex justify-between gap-2 text-base font-bold" style={{ color: VERDICT[planResult.verdict].color }}>
                  {VERDICT[planResult.verdict].title}
                  <button className="cursor-pointer text-ground/60" onClick={() => setPlan(null)} aria-label="Close the plan result">✕</button>
                </p>
                {planResult.line.length > 0 && <p className="text-ground/70">Tried: {planResult.line.join(" ")}</p>}
                {planResult.notes.map((note) => <p key={note}>{note}</p>)}
              </div>
            ) : check.isPending ? (
              <p>Checking your plan against their best replies…</p>
            ) : retrying ? (
              <p>Find a better move than the one played in the game.</p>
            ) : comment && shownMove ? (
              <div>
                <p className="flex items-center gap-2">
                  <LabelBadge label={comment.label} size={22} />
                  <span className="min-w-0 flex-1 text-base leading-tight font-bold">{shownMove.san} {VERDICT_OF[comment.label]}</span>
                  {evaluation && (
                    <span className={`shrink-0 rounded border border-ground/15 px-1.5 text-xs font-bold tabular-nums ${evaluation.white >= 0.5 ? "bg-cream" : "bg-ground text-cream"}`}>
                      {formatEval(evaluation)}
                    </span>
                  )}
                </p>
                <p className="mt-1">{comment.text}</p>
              </div>
            ) : lastTried ? (
              <p>Rating {lastTried.san}…</p>
            ) : (
              <p>
                {review ? "Step through the game, or drag a piece to try another move." : "I'm going through your game. Comments appear here shortly."}
                <span className="hidden pointer-fine:inline"> Right-drag to draw your plan; hold Shift for their replies.</span>
              </p>
            )}
            {showBest && best && !planResult && !position.isGameOver() && (
              <p className="mt-1.5">
                <span className="font-bold text-[#17648f]">Best here: {toSan(fen, best.moves.slice(0, 1))[0]}. </span>
                {reasonFor(fen, best)}
              </p>
            )}
            {threatsOn && (
              <p className="mt-1.5 font-medium text-[#77399f]">
                {position.inCheck() ? "The side to move is in check, so deal with that first."
                  : threat.isFetching ? "Looking for threats…"
                  : threat.data ? threat.data.text
                  : "No immediate threat."}
              </p>
            )}
            {showBest && !best && live.isFetching && <p className="mt-1.5 text-ground/70">Looking for the best move…</p>}
            {onGame && !retrying && ready && ply > 0 && ((ply - 1) % 2 === 0) === (game.color === "white") && (
              <NoteBox
                key={ply} note={study.notes?.[ply - 1]}
                onSave={(note) => update((s) => {
                  const { [ply - 1]: _old, ...notes } = s.notes ?? {};
                  return { ...s, notes: note ? { ...notes, [ply - 1]: note } : notes };
                })}
              />
            )}
          </Coach>
        </div>

        {detail && (
          // Keyed by position, so a new move starts at the top.
          <section key={spot} aria-label="Detailed explanation" className="min-h-60 flex-1 overflow-y-auto px-4 py-3 text-sm lg:min-h-0">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-bold">{shownMove!.san} in detail</h2>
              <button className="btn-plain py-1" onClick={() => setExplaining(false)}>Close</button>
            </div>
            {detail.map((section) => (
              <div key={section.title} className="mt-3">
                <h3 className="font-semibold">{section.title}</h3>
                <ul className="mt-1 flex flex-col gap-1 text-muted">
                  {section.points.map((point) => <li key={point}>{point}</li>)}
                </ul>
              </div>
            ))}
          </section>
        )}

        <div className={`flex-col gap-1.5 border-b border-line px-3 py-2 ${detail ? "hidden" : "flex"}`}>
          <AnalyseControls data={analysis.data} busy={start.isPending} onStart={start.mutate} onCancel={() => cancel.mutate()} />
          {problem && <p role="alert" className="text-sm text-loss">{problem}</p>}
          {review && <EvalGraph moves={review.moves} ply={ply} onSelect={(n) => { setPlaying(false); go(n); }} />}
          {myShare !== null && review && (
            <p className="hidden text-xs text-muted [@media(min-height:1100px)]:block">Players around {game.userRating} score {Math.round(myShare * 100)}% from your side of this position.</p>
          )}
          {moments.length > 0 && (
            <div className="flex items-center gap-2 text-sm">
              <button className="btn-plain py-1" onClick={() => toMoment(-1)} aria-label="Previous key moment">‹</button>
              <button className="btn-plain flex-1 py-1" onClick={() => toMoment(1)}>
                {moment >= 0 ? `Key moment ${moment + 1} of ${moments.length}` : `Show key moments (${moments.length})`}
              </button>
              <button className="btn-plain py-1" onClick={() => toMoment(1)} aria-label="Next key moment">›</button>
            </div>
          )}
          {showBest && lines.length > 0 && (
            <ul className="flex flex-col gap-1 text-xs">
              {lines.map((line, i) => (
                <li key={i} className={`items-center gap-2 ${i ? "hidden [@media(min-height:1100px)]:flex" : "flex"}`}>
                  <span className={`w-12 shrink-0 rounded px-1 py-0.5 text-center font-bold tabular-nums ${line.white >= 0.5 ? "bg-cream text-ground" : "bg-ground text-cream"}`}>
                    {formatEval(line)}
                  </span>
                  <span className="truncate text-muted">{toSan(fen, line.moves).join(" ")}</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        {review && !detail && (
          <div className="grid grid-cols-2 gap-1 px-2 pt-2" role="tablist">
            {(["moves", "summary"] as const).map((name) => (
              <button
                key={name} role="tab" aria-selected={tab === name} onClick={() => setTab(name)}
                className="cursor-pointer rounded-md py-1 text-sm font-semibold text-muted capitalize hover:text-ink aria-selected:bg-raised aria-selected:text-ink"
              >
                {name}
              </button>
            ))}
          </div>
        )}
        {review && tab === "summary" && !detail && (
          <div className="px-3 py-2 lg:min-h-48 lg:flex-1 lg:overflow-y-auto">
            <ReviewSummary
              review={review} onFind={find}
              white={game.color === "white" ? game.username : game.opponent}
              black={game.color === "black" ? game.username : game.opponent}
              whiteRating={game.color === "white" ? game.userRating : game.opponentRating}
              blackRating={game.color === "black" ? game.userRating : game.opponentRating}
            />
          </div>
        )}
        <MoveList
          plies={plies} startFen={startFen} spent={spent} labels={review?.moves.map((m) => m.label) ?? []}
          variations={study.variations} triedLabel={triedLabel} ply={ply} cursor={cursor}
          hidden={!!detail || (!!review && tab === "summary")}
          onPly={(n) => { setPlaying(false); go(n); }} onCursor={goSide}
          onDelete={(line) => {
            go(ply);
            update((s) => ({ ...s, variations: s.variations.filter((_, i) => i !== line) }));
          }}
        />

        <div className="sticky bottom-0 z-10 mt-auto shrink-0 border-t border-line bg-panel p-2">
          <div className="mb-1.5 flex flex-wrap items-stretch gap-1.5 [&>button]:flex-auto">
            {!onGame && <button className="btn min-h-12 px-2" onClick={() => go(ply)}>Back</button>}
            {canRetry && <button className={tool} onClick={() => { go(ply - 1); setRetrying(true); }}>Retry</button>}
            <button className={tool} aria-pressed={showBest} onClick={toggleBest}>Best move</button>
            <button className={tool} aria-pressed={threatsOn} onClick={() => setThreatsOn(!threatsOn)}>Threats</button>
            {(["mine", "theirs"] as const).map((kind) => (
              <button
                key={kind} className={tool} aria-pressed={drawWith === kind}
                onClick={() => { setDrawWith(drawWith === kind ? null : kind); setDrawFrom(null); setSelected(null); }}
              >
                <span aria-hidden style={{ color: COLOR[kind] }}>➚ </span>{kind === "mine" ? "Plan" : "Replies"}
              </button>
            ))}
            {planArrows.length > 0 && <button className={tool} disabled={check.isPending} onClick={() => check.mutate()}>Check plan</button>}
            {drawing && (drawing.arrows.length > 0 || drawing.squares.length > 0) && <button className={tool} onClick={clearMarks}>Clear</button>}
          </div>
          <div className="grid grid-cols-7 gap-1.5">
            <button className="btn-plain px-0" onClick={() => go(0)} aria-label="First move" title="First move (Home)">⏮</button>
            <button className="btn-plain px-0" onClick={back} aria-label="Previous move" title="Previous move (←)">◀</button>
            <button
              className="btn px-0" title="Play (space)" aria-label={playing ? "Pause" : "Play"}
              onClick={() => { if (!playing && (cursor || ply === plies.length)) go(0); setPlaying(!playing); }}
            >
              {playing ? "❚❚" : "▶"}
            </button>
            <button className="btn-plain px-0" onClick={forward} aria-label="Next move" title="Next move (→)">▶︎|</button>
            <button className="btn-plain px-0" onClick={() => go(plies.length)} aria-label="Last move" title="Last move (End)">⏭</button>
            <button className="btn-plain px-0" onClick={() => setFlipped(!flipped)} aria-label="Flip board" title="Flip board (f)">⇅</button>
            <button
              className="btn-plain px-0" aria-pressed={sound} aria-label="Sound" title={sound ? "Sound on" : "Sound off"}
              onClick={() => { setSound(!sound); setSoundState(!sound); if (!sound) play("move"); }}
            >
              {sound ? "🔊" : "🔇"}
            </button>
          </div>
        </div>
      </aside>
    </div>
  );
}
