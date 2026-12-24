import { useRef } from "react";
import type { Analysis } from "../lib/api.ts";

interface Props {
  data: Analysis | undefined;
  busy: boolean;
  onStart: (depth: number) => void;
  onCancel: () => void;
}

/** A quick review starts by itself when a game is opened; these go further. */
const STRONGER = [[16, "Standard analysis"], [18, "Deep analysis"]] as const;

/** Progress of a review, or the buttons for a stronger one. */
export function AnalyseControls({ data, busy, onStart, onCancel }: Props) {
  const job = data?.job;

  // Time remaining, from the speed seen since this screen started watching.
  const first = useRef<{ done: number; at: number } | null>(null);
  if (job?.status !== "running" || !job.total) first.current = null;
  else first.current ??= { done: job.done, at: Date.now() };
  let remaining = "";
  if (job && first.current && job.done - first.current.done >= 3) {
    const perMove = (Date.now() - first.current.at) / (job.done - first.current.done);
    const seconds = (perMove * (job.total - job.done)) / 1000;
    remaining = seconds < 60 ? ", under a minute left" : `, about ${Math.round(seconds / 60)} min left`;
  }

  if (job && job.status !== "error") {
    const share = job.total ? job.done / job.total : 0;
    return (
      <div className="flex items-center gap-3" aria-live="polite">
        <div className="min-w-0 flex-1">
          <p className="mb-1 text-sm">
            {job.status === "queued"
              ? `Waiting for ${job.ahead} game${job.ahead === 1 ? "" : "s"} ahead`
              : job.total ? `Analysing move ${Math.min(job.done + 1, job.total)} of ${job.total}${remaining}` : "Starting the engine"}
          </p>
          <div className="h-2 overflow-hidden rounded-full bg-raised">
            <div className="h-full bg-go transition-[width]" style={{ width: `${share * 100}%` }} />
          </div>
        </div>
        <button className="btn-plain" onClick={onCancel}>Cancel</button>
      </div>
    );
  }

  const review = data?.review;
  return (
    <div className="flex flex-wrap items-center gap-2">
      {review && (
        <span className="mr-1 text-xs text-muted" title={review.engine}>
          Depth {review.depth}{review.outdated && ", older rules"}
        </span>
      )}
      {STRONGER.map(([depth, name]) => {
        const done = !!review && !review.outdated && review.depth >= depth;
        return (
          <button
            key={depth} className="btn-plain flex-1 py-1.5" disabled={busy || !data || done} onClick={() => onStart(depth)}
            title={done ? "Already analysed at this strength or higher" : `Depth ${depth}${depth === 18 ? ", slowest" : ""}`}
          >
            {done && review.depth === depth ? `${name} ✓` : name}
          </button>
        );
      })}
      {job?.error && <p role="alert" className="w-full text-sm text-loss">Analysis failed: {job.error}</p>}
    </div>
  );
}
