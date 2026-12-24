import { useState } from "react";
import { useNavigate } from "react-router";
import type { Stats } from "../lib/api.ts";

const WORD = { win: "Won", draw: "Drew", loss: "Lost" };

/** Recent results, oldest to newest: wins stand above the line, losses hang below. */
export function FormStrip({ recent }: { recent: Stats["recent"] }) {
  const navigate = useNavigate();
  const [active, setActive] = useState<Stats["recent"][number] | null>(null);
  const wins = recent.filter((g) => g.outcome === "win").length;
  return (
    <section aria-label="Recent results">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold">Last {recent.length} games</h2>
        <p className="text-sm text-muted" aria-live="polite">
          {active
            ? `${WORD[active.outcome]} against ${active.opponent} on ${new Date(active.endTime * 1000).toLocaleDateString()}`
            : `${wins} won. Pick a bar to open that game.`}
        </p>
      </div>
      <div className="flex h-20 items-stretch gap-[3px]" onMouseLeave={() => setActive(null)}>
        {recent.map((g) => (
          <button
            key={g.id} className="group relative min-w-0 flex-1 cursor-pointer"
            aria-label={`${WORD[g.outcome]} against ${g.opponent}`}
            onMouseEnter={() => setActive(g)} onFocus={() => setActive(g)}
            onClick={() => navigate(`/games/${g.id}`)}
          >
            <span
              className={`absolute inset-x-0 rounded-sm transition-[filter] group-hover:brightness-150 group-focus-visible:brightness-150 ${
                g.outcome === "win" ? "bottom-1/2 mb-px h-[46%] bg-go"
                : g.outcome === "loss" ? "top-1/2 mt-px h-[46%] bg-loss"
                : "top-[42%] h-[16%] bg-muted"
              }`}
            />
          </button>
        ))}
      </div>
    </section>
  );
}
