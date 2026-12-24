/** What the insights and repertoire screens receive. */
export interface Results {
  games: number;
  /** Share of points scored: a win is 1, a draw a half. */
  score: number;
}

export interface Group extends Results {
  name: string;
  accuracy: number | null;
  analysed: number;
}

export interface Rate {
  name: string;
  moves: number;
  /** Share of those moves that were mistakes or blunders. */
  errors: number;
}

export interface Finding {
  id: string;
  title: string;
  detail: string;
  /** How many analysed games show it. */
  games: number;
  /** Winning chance lost per analysed game, 0 to 1. */
  cost: number;
  examples: { gameId: number; ply: number }[];
}

export interface Insights {
  totalGames: number;
  analysedGames: number;
  findings: Finding[];
  accuracy: [time: number, accuracy: number][];
  openings: (Group & { color: "white" | "black" })[];
  colors: Group[];
  timeClasses: Group[];
  phases: Rate[];
  timeSpent: Rate[];
  clockLeft: Rate[];
  tactics: { role: "allowed" | "missed"; kind: string; count: number; games: number }[];
  /** Games where you were winning, and how many you won. */
  converting: { games: number; won: number };
  /** Games where you were lost, and how many you did not lose. */
  saving: { games: number; saved: number };
  /** Your reply when the opponent has just made a mistake. */
  punishing: { chances: number; taken: number };
  afterResult: (Results & { name: string })[];
  timeOfDay: (Results & { name: string })[];
  style: string[];
  /** Mistakes grouped by the reason noted for the move. */
  reasons: Rate[];
  /** How the games that were lost ended. */
  losses: { name: string; games: number }[];
}

export interface Period {
  games: number;
  score: number;
  ratingChange: number;
  analysed: number;
  accuracy: number | null;
  /** Mistakes and blunders per analysed game. */
  errors: number | null;
}

export interface Weekly {
  week: Period;
  before: Period;
  /** Games this week without a review. */
  unanalysed: number;
  better: string[];
  worse: string[];
  focus: { title: string; detail: string } | null;
}

export interface RepertoirePosition {
  color: "white" | "black";
  fen: string;
  /** Moves that lead here, in notation. */
  path: string[];
  times: number;
  yours: { uci: string; san: string; times: number; score: number; book: boolean }[];
  /** Moves from this position found in the opening book. */
  book: { uci: string; san: string }[];
  chosen: { uci: string; san: string; box: number; nextDue: number } | null;
}
