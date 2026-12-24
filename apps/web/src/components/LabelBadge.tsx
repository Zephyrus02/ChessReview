import type { Label } from "@chess/core";
import { LABEL_STYLE } from "../lib/labels.ts";

export function LabelBadge({ label, size = 18 }: { label: Label; size?: number }) {
  const { name, mark, color } = LABEL_STYLE[label];
  return (
    <span
      role="img" aria-label={name} title={name}
      className="inline-grid shrink-0 place-items-center rounded-full leading-none font-extrabold text-white"
      style={{ width: size, height: size, backgroundColor: color, fontSize: size * 0.56 }}
    >
      {mark}
    </span>
  );
}
