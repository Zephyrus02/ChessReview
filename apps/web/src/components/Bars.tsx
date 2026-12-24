/** One measure compared across a few named groups. The value is always written out. */
export function Bars({ rows }: { rows: { name: string; value: number; label: string; detail: string }[] }) {
  const top = Math.max(...rows.map((r) => r.value), 0.0001);
  return (
    <ul className="flex flex-col gap-2 text-sm">
      {rows.map((r) => (
        <li key={r.name} className="grid grid-cols-[minmax(0,11rem)_1fr_3rem] items-center gap-3 rounded px-1 hover:bg-raised" title={`${r.name}: ${r.label}, ${r.detail}`}>
          <span className="leading-tight">
            {r.name}
            <span className="block text-xs text-muted">{r.detail}</span>
          </span>
          <span className="h-3">
            <span className="block h-full rounded-r bg-go" style={{ width: `${(r.value / top) * 100}%` }} />
          </span>
          <span className="text-right font-semibold tabular-nums">{r.label}</span>
        </li>
      ))}
    </ul>
  );
}
