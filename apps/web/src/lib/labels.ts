import type { Label } from "@chess/core";

export const LABEL_STYLE: Record<Label, { name: string; mark: string; color: string }> = {
  brilliant: { name: "Brilliant", mark: "!!", color: "#1fb5a6" },
  critical: { name: "Critical", mark: "!", color: "#5b8fc4" },
  best: { name: "Best", mark: "★", color: "#81b64c" },
  excellent: { name: "Excellent", mark: "✓", color: "#96bc4b" },
  okay: { name: "Okay", mark: "•", color: "#8fae8a" },
  inaccuracy: { name: "Inaccuracy", mark: "?!", color: "#e8b53c" },
  mistake: { name: "Mistake", mark: "?", color: "#e8853c" },
  blunder: { name: "Blunder", mark: "??", color: "#e0453c" },
  theory: { name: "Theory", mark: "≡", color: "#a88865" },
};
