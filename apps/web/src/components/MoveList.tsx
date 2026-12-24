import { applyUci, type Cursor, type Label, type Variation } from "@chess/core";
import { Chess } from "chess.js";
import { Fragment, useEffect, useRef, useState } from "react";
import { LabelBadge } from "./LabelBadge.tsx";

interface Props {
  plies: { san: string; fen: string }[];
  startFen: string;
  spent: (number | null)[];
  labels: (Label | undefined)[];
  variations: Variation[];
  /** Label of a tried move, once rated. */
  triedLabel: (line: number, index: number) => Label | undefined;
  ply: number;
  cursor: Cursor | null;
  hidden: boolean;
  onPly: (ply: number) => void;
  onCursor: (cursor: Cursor) => void;
  onDelete: (line: number) => void;
}

const sanOf = (fen: string, moves: string[]) => {
  const chess = new Chess(fen);
  const out: string[] = [];
  for (const uci of moves) {
    try {
      out.push(applyUci(chess, uci).san);
    } catch {
      break;
    }
  }
  return out;
};

export function MoveList(props: Props) {
  const { plies, startFen, spent, labels, variations, ply, cursor, onPly } = props;
  const list = useRef<HTMLOListElement>(null);
  const longest = Math.max(1, ...spent.map((s) => s ?? 0));

  const [height, setHeight] = useState(0);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setHeight(entry!.contentRect.height));
    observer.observe(list.current!);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const box = list.current;
    if (!box) return;
    const row = box.querySelector<HTMLElement>("[aria-current]");
    if (!row) box.scrollTop = 0;
    else if (row.offsetTop < box.scrollTop || row.offsetTop > box.scrollTop + box.clientHeight - 40)
      box.scrollTop = row.offsetTop - box.clientHeight / 2;
  }, [ply, cursor?.line, cursor?.length, height]);

  /** Side lines that replace the move at this index (or continue past the end). */
  const sideLines = (index: number) =>
    variations.map((v, line) => ({ v, line })).filter(({ v }) => v.from === index).map(({ v, line }) => {
      const before = v.from ? plies[v.from - 1]?.fen : startFen;
      if (!before) return null;
      return (
        <li key={`v${line}`} className="col-span-3 mb-1 ml-8 flex items-start gap-1 rounded-md border-l-2 border-go bg-ground/60 px-2 py-1">
          <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1">
            {sanOf(before, v.moves).map((san, i) => {
              const number = Math.floor((v.from + i) / 2) + 1;
              const white = (v.from + i) % 2 === 0;
              const label = props.triedLabel(line, i);
              return (
                <Fragment key={i}>
                  {(white || i === 0) && <span className="text-muted">{number}{white ? "." : "…"}</span>}
                  <button
                    aria-current={cursor?.line === line && cursor.length === i + 1 ? "step" : undefined}
                    className="flex cursor-pointer items-center gap-1 rounded px-1 py-0.5 hover:bg-raised aria-[current]:bg-line"
                    onClick={() => props.onCursor({ line, length: i + 1 })}
                  >
                    {label && <LabelBadge label={label} size={14} />}
                    {san}
                  </button>
                </Fragment>
              );
            })}
          </span>
          <button className="cursor-pointer px-1 text-muted hover:text-loss" onClick={() => props.onDelete(line)} aria-label="Delete this side line">
            ✕
          </button>
        </li>
      );
    });

  return (
    <ol
      ref={list} hidden={props.hidden}
      className="relative grid h-72 shrink-0 grid-cols-[2.5rem_1fr_1fr] content-start overflow-y-auto p-2 text-sm lg:h-auto lg:min-h-28 lg:flex-1 lg:shrink tall:lg:min-h-40 [&[hidden]]:hidden"
    >
      {plies.map((p, i) => (
        <li key={i} className="contents">
          {i % 2 === 0 && <span className="py-1.5 pl-1 text-muted">{i / 2 + 1}.</span>}
          <button
            aria-current={!cursor && ply === i + 1 ? "step" : undefined}
            className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left font-semibold hover:bg-raised aria-[current]:bg-line"
            style={{ gridColumnStart: i % 2 === 0 ? 2 : 3 }}
            onClick={() => onPly(i + 1)}
          >
            <span className="w-5">{labels[i] && <LabelBadge label={labels[i]} />}</span>
            <span className="w-14">{p.san}</span>
            {spent[i] != null && (
              <span className="ml-auto flex items-center gap-1.5 text-xs font-normal text-muted tabular-nums">
                <span className="h-1 rounded-full bg-muted/50" style={{ width: `${(spent[i]! / longest) * 16}px` }} />
                <span className="w-9 text-right">{spent[i]! < 10 ? spent[i]!.toFixed(1) : Math.round(spent[i]!)}s</span>
              </span>
            )}
          </button>
          {sideLines(i)}
        </li>
      ))}
      {sideLines(plies.length)}
    </ol>
  );
}
