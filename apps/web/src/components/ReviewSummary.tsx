import { LABELS, type Label } from "@chess/core";
import type { Analysis } from "../lib/api.ts";
import { LABEL_STYLE } from "../lib/labels.ts";
import { LabelBadge } from "./LabelBadge.tsx";

interface Props {
  review: NonNullable<Analysis["review"]>;
  white: string;
  black: string;
  onFind: (label: Label, white: boolean) => void;
}

export function ReviewSummary({ review, white, black, onFind }: Props) {
  const count = (label: Label, isWhite: boolean) =>
    review.moves.filter((m) => m.label === label && (m.fen.split(" ")[1] === "w") === isWhite).length;
  const score = (value: number | null) => (
    <span className="inline-block rounded-md bg-cream px-3 py-1 font-display text-lg font-bold text-ground tabular-nums">
      {value === null ? "–" : value.toFixed(1)}
    </span>
  );
  return (
    <table className="w-full text-sm">
      <thead>
        <tr>
          <th className="w-2/5 pb-2 text-left font-normal text-muted">Accuracy</th>
          <th className="pb-2"><span className="mb-1 block truncate font-semibold">{white}</span>{score(review.whiteAccuracy)}</th>
          <th className="pb-2"><span className="mb-1 block truncate font-semibold">{black}</span>{score(review.blackAccuracy)}</th>
        </tr>
      </thead>
      <tbody>
        {LABELS.map((label) => (
          <tr key={label} className="border-t border-line">
            <th className="py-1 text-left font-medium">
              <span className="flex items-center gap-2"><LabelBadge label={label} />{LABEL_STYLE[label].name}</span>
            </th>
            {[true, false].map((isWhite) => {
              const n = count(label, isWhite);
              return (
                <td key={String(isWhite)} className="text-center tabular-nums">
                  <button
                    className="w-full cursor-pointer rounded py-1 font-bold hover:bg-raised disabled:cursor-default disabled:text-muted disabled:hover:bg-transparent"
                    disabled={!n} onClick={() => onFind(label, isWhite)}
                    aria-label={`${n} ${LABEL_STYLE[label].name} moves by ${isWhite ? white : black}. Show the next one.`}
                  >
                    {n}
                  </button>
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
