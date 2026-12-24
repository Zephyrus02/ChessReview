# Chess Game Reviewer: Build Plan

Drafted 2026-12-23. Status (2026-12-24): phases 0 to 9 built; not yet hosted anywhere.
The Docker image and HTTPS setup were tested locally; CI steps passed in an Ubuntu container
but the workflow has not run on GitHub. 
Phase 5 calibration (`npm run fit`, 2,700 random and 360 reviewed games):
- Real results give a much flatter curve than Chess.com's accuracy implies (at 600, +3
  pawns scores about 63%). It is shown in the review as information, not used for labels.
- Accuracy uses slope 0.0055, fitted to Chess.com's scores (mean gap still 8.4 points).
- Labels keep slope 0.00368. They have not been checked against Chess.com per-move labels.
- Trapped pieces are not detected. Miss and Tricky labels are not implemented.

Phase 6 notes: bulk analysis runs one single-thread engine per core (about 14 s a game at
depth 14 on 8 cores, against about 3 minutes with one multi-threaded engine). Endgame and
phase splits use simple material rules. Findings need at least five games.

Phase 7 notes: puzzles are a sample of the Lichess database (`npm run puzzles`). Formats built:
find the move, play something safe, convert an advantage, and timed solving. Not built: our own
generator from Lichess games, "name the threat", and holding a bad position over several moves.
Games get a depth 14 review when first opened; depth 16 and 18 are on request.

Phase 8 notes: the sparring opponent weights the engine's candidate moves by rating and is not
calibrated. Opponents are stored as accounts flagged `opponent`, with the newest three months.
Notes are kept with the game's side lines and arrows.

Differences from the design below: the browser engine is the lite single-threaded build
(depth 14, capped at 2.5 s per search), and side lines and arrows are stored together
in one `study` record per game.

## 1. Goal

A website where each user logs in, links their Chess.com username, and gets a tool that:

1. Imports all your finished games from your Chess.com profile.
2. Reviews each game with Stockfish and labels every move the way Chess.com does.
3. Explains in a sentence or two why each move got its label.
4. Lets you leave the game at any point, try other moves, and get the same feedback on them.
5. Saves every analysis to a database.
6. Finds your playing patterns and habits and designs puzzles around them.

## 2. One limit to accept up front

Chess.com publishes its label bands but not the model that turns an engine score and a
rating into "expected points", nor its search settings. We can copy the categories,
rules and layout closely, but **some moves will be labelled differently**.

The way to get close is calibration (section 6.6): fit winning chances to real results by
rating, and compare with Chess.com's accuracy scores. Per-move labels are not available
in bulk, so label agreement can only be spot-checked against a few of your own reviews.
The aim there is 85% of moves with the same label, but that is untested.

## 3. Features

### Review screen (modelled on your screenshot)
- Board with vertical eval bar, last-move highlight, label badge on the destination square
- Blue arrow for the best move (can be switched off)
- Top 3 engine lines with scores, depth and engine version
- Opening name
- Two-column move list with label badges
- Start / back / forward / end buttons, arrow-key navigation, board flip
- Summary table: count of each label for White and Black, accuracy for each side
- Eval graph across the game, clickable
- Explanation panel for the selected move
- "Retry this mistake" button

### Trying other moves (inside the review screen, no mode switch)
- At any point in a review, drag or click any piece to play a different move
- Each tried move is evaluated and gets a label badge and a short comment
- Play on for as many moves as you like, for either side; step back or branch again
- Side lines appear indented under the game move they replace
- Compare with the move actually played; "Back to game" returns to it
- Side lines can be saved
- Moves tried here never count towards your habit statistics

### Plan arrows
- Right-click and drag to draw an arrow; right-click a square to highlight it
- Shift and Ctrl give different colours, for example your plan and the opponent's threats
- Arrows stay attached to their position and are saved with the game
- A "clear" button removes them, and a draw toggle makes arrows work on touch screens
- Your arrows look different from the engine's best-move arrow

### Check my plan button
- Draw your intended moves as arrows; they are numbered in the order drawn
- Arrows in the opponent's colour, if drawn, are the replies you expect
- The engine plays your moves in order against the opponent's strongest replies (top 3 tried)
- Verdict: **Works**, **Works only if** (the opponent must cooperate), or **Fails**
- Shows the reply that stops the plan, at which step, and what it costs
- Says when a planned move becomes illegal or unsafe after a reply
- Suggests a better move order or an alternative plan when one exists
- The verdict only covers the lines searched to the set depth; it is not a proof
- Plan checks are saved with the arrows and never count towards game statistics

### Best move button
- "Show best move" draws the engine's move for the current position, in the game or a side line
- Shows the evaluation, the expected follow-up and a one-line reason
- Hidden until pressed while you are trying moves or retrying a mistake, so it does not
  give the answer away

### More review tools
- **Key moments:** a short tour of the three to five moves that decided the game
- **Show threats:** what the opponent would do if it were their turn now (not available while in check)
- **Guess first:** replay a game with the moves hidden, choose your move, then compare with what you played
- **Play it out:** continue from any position against an engine set near your level
- **Thought notes:** record why you played a move; the reasons are compared with results over time

### Between games
- **Opening repertoire:** where you usually leave theory, what to play there, and drills for it
- **Weekly report:** what improved, what got worse, one thing to focus on next
- **Opponent preparation:** enter a username to see their usual openings and common mistakes
  from public games. For use before a game, never during one

### Games
- List of all games, with filters: date, time control, colour, result, opening, rating, analysed or not
- Preview any game without analysing it
- Analyse one game, a selection, or everything in the background, with progress and pause
- Paste a PGN to review a game from elsewhere

### Insights and Training
- See sections 8 and 9

## 4. Tech stack

| Layer | Choice | Reason |
|---|---|---|
| Language | TypeScript everywhere | One classifier shared by server and browser, so game review and explore mode agree |
| Frontend | React + Vite | Everything is behind a login, so no server rendering is needed |
| Login | Better Auth (email and password) | Sessions and password hashing without writing our own |
| Board | react-chessboard | Supports arrows, drag and drop, and custom square rendering for badges |
| Rules and PGN | chess.js | Move legality, FEN, PGN |
| Styling / state / charts | Tailwind, Zustand, TanStack Query, Recharts | Small and well known |
| Backend | Node + Fastify | Light, same language as the frontend |
| Database | SQLite with Drizzle | One file, no database server, easy to back up. Enough for a small group of users; move to Postgres if it grows |
| Batch engine | Native Stockfish (current release, pinned) on the backend | Faster than the browser build and keeps running with the tab closed |
| Live engine | stockfish.js (WASM) in a Web Worker | Instant response in explore mode, no server load |
| Packaging | Docker Compose | Same setup on your Mac and on a server |

### Engine placement
The full network in the browser build is about 94 MB; the lite build is under 2 MB.
The browser uses lite by default (optional full download). Game reviews that get saved
use the native full-strength engine, so your statistics come from one consistent source.

Multithreaded WASM needs these headers on the site:
`Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp`.

A browser-only design (no server engine) is cheaper to host, but bulk analysis of
hundreds of games would need the tab open for hours.

## 5. Architecture

```
Browser (React)
  |- Review / Explore / Games / Insights / Train
  |- Web Worker: Stockfish WASM  -> live evaluation
  |
  | REST + server-sent events (analysis progress)
  v
Backend (Fastify)
  |- Chess.com importer
  |- Job queue (stored in SQLite, resumable)
  |- Engine pool: native Stockfish processes
  |- Insights and puzzle builder
  v
SQLite

packages/core (shared): win probability, classifier, accuracy,
                        tactic detectors, explanation templates
```

```
chess/
  apps/web/        React app
  apps/server/     API, importer, workers
  packages/core/   shared chess logic (pure, fully unit tested)
  data/            opening book, SQLite file
```

## 6. Analysis engine

### 6.1 Pipeline per game
1. Parse the PGN, including clock times where present.
2. Mark opening moves found in the book as **Theory**.
3. For each position, search with 3 lines (MultiPV 3). Depth 16 for bulk analysis, 18 or
   more when a single game is opened (see measured speeds below).
4. If the played move is not among the 3, search it separately at the same depth.
5. Convert scores to expected points using the player's rating.
6. Points lost = value of the best move minus value of the played move.
7. Apply the special rules, detect tactics, write the explanation.
8. Cache results by position so repeated openings are not searched twice.

Measured on your Mac (Stockfish 19, 6 threads, 3 lines, 32 positions from one game).
The account has 1,305 games with about 70,500 positions.

| Depth | Seconds per position | One 54-position game | All games, before caching |
|---|---|---|---|
| 14 | 0.47 | 25 s | about 9 hours |
| 16 | 1.63 | 1.5 min | about 32 hours |
| 18 | 6.63 | 6 min | about 130 hours |

So bulk analysis works newest game first, can be paused, and does not need every game.
With several users on one server, analysis jobs take turns.

### 6.2 Expected points
A logistic curve from engine score to winning chance, with steepness depending on
rating. Start from the Lichess formula
`win% = 50 + 50 * (2 / (1 + exp(-0.00368208 * cp)) - 1)`, then fit the rating term
during calibration. Forced mates are handled separately.

### 6.3 Labels
Your nine labels. Bands are Chess.com's published expected-points-lost values
("Good" there is "Okay" in your table).

| Label | Rule |
|---|---|
| Brilliant | A sound piece sacrifice that is best or nearly best; you are not left in a bad position and were not already completely winning |
| Critical | The only good move, or one that changes the outcome (losing to equal, equal to winning) |
| Best | 0.00 lost |
| Excellent | up to 0.02 |
| Okay | 0.02 to 0.05 |
| Inaccuracy | 0.05 to 0.10 |
| Mistake | 0.10 to 0.20 |
| Blunder | more than 0.20 |
| Theory | Position is in the opening book |

Numeric cut-offs for Brilliant and Critical ("nearly best", "bad position", "only good
move") are our own and get tuned in calibration. Only legal moves and obvious
recaptures are never Critical or Brilliant.

Chess.com also has Miss and Tricky. They are not in your table, so they are left for later.

### 6.4 Accuracy and rating estimate
Per-move accuracy from the Lichess formula
`103.1668 * exp(-0.04354 * winPercentLost) - 3.1669`, combined into a game score.
It will not match Chess.com's number exactly. An estimated game rating can be added
once there is enough data, and will be marked as a rough estimate.

### 6.5 Explanations
Built from facts the code can verify, not guessed:
- hanging or under-defended piece (exchange evaluation)
- fork, pin, skewer, discovered attack, trapped piece, back-rank weakness
- mate allowed or missed
- material won or lost along the engine line
- positional notes: king safety, pawn structure, development, activity

Example: "Blunder. Rxb3 leaves your back rank weak. Qd1 keeps the pressure and
threatens Qd8+."

Optional later layer: an LLM rewrites these facts into friendlier text. It never
evaluates moves itself, and it has a per-call cost.

### 6.6 Calibration
Data: rapid games rated 400 to 1300, collected through Chess.com's public API
(`npm run collect -- <username>`, stored in `data/calibration/`, without usernames).

1. **Winning chances by rating:** evaluate positions from the randomly sampled games and
   fit the curve to how those games actually ended.
2. **Accuracy check:** games reviewed on Chess.com carry its accuracy scores. Compare
   ours with them and tune the cut-offs.
3. **Label check:** the public API has no per-move labels, and scraping them is not
   allowed without Chess.com's permission. For a direct comparison, note the label count
   table for a few of your own reviews.

Without per-move labels, label agreement can only be measured on those few reviews.

## 7. Chess.com import

Uses the public, read-only API. Only your username is needed, never your password.

- `GET /pub/player/{username}/games/archives` lists months
- `GET /pub/player/{username}/games/{YYYY}/{MM}` returns that month's games
- Request one at a time (parallel requests can get 429), with a descriptive User-Agent
- Store ETags so later syncs fetch only what changed
- Data can lag behind the site by hours

## 8. Database and habit tracking

```
user           login details and sessions (Better Auth)
chess_account  user_id, username, last_synced_at
games          account_id, chesscom_url (unique per account), pgn, date, time_control, colour, result,
               ratings, eco, opening, synced_at
analyses       game_id, engine_version, depth, classifier_version, accuracy
moves          analysis_id, ply, fen, played, best, eval_before, eval_after,
               points_lost, label, phase, seconds_spent, explanation
motifs         move_id, type (fork, hanging piece...), role (missed / allowed)
position_cache fen, engine_version, depth, lines
variations     game_id, from_ply, moves, labels
annotations    game_id, fen, arrows, highlights, plan_verdict
notes          move_id, text, reason_tag
repertoire     colour, fen, chosen_move, next_due
weaknesses     type, context, frequency, points_cost, evidence_count, updated_at
puzzles        source, fen, solution, themes, format, rating, weakness_id
attempts       puzzle_id, correct, seconds, next_due
```

Raw engine scores are stored, so labels can be recomputed after tuning without
re-running the engine.

Insights:
- Accuracy and rating trend
- Results and accuracy by opening, colour, time control
- Error rate by game phase
- Most frequent missed and allowed tactics
- Time habits: blunders under time pressure, moves played too fast
- Converting winning positions; saving lost ones
- Play after an opponent's mistake, after a loss, by time of day
- Plain-language style summary (sharp or quiet, favourite structures), shown only
  where there are enough games to mean something

## 9. Puzzles designed around your habits

Puzzles are **not** replays of positions from your games. Your games are used only to
work out how you play. Every puzzle is a position you have not played.

### 9.1 Weakness profile
Built from all analysed games and updated after each new one. Each entry records:

- what goes wrong (for example: missing knight forks, leaving the back rank weak,
  trading into a lost ending)
- where it happens: opening, pawn structure, game phase, colour
- when it happens: time pressure, moving too fast, while winning, after an opponent's threat
- how often, and how many expected points it costs you
- how many games support it, so one bad day is not treated as a habit

### 9.2 Where the positions come from
1. **Lichess puzzle database:** filtered by theme, opening, pawn structure, phase and
   your level.
2. **Our own generator, for habits no existing theme covers:** scan public games
   (Lichess game database) for positions that resemble your problem situations, then
   keep only those Stockfish confirms have a clear answer. It runs as a background job.

An LLM does not invent positions. Every puzzle comes from a real game and is
engine-verified.

### 9.3 Puzzle formats, matched to the habit
| Habit found | Puzzle format |
|---|---|
| Missing your own tactics | Find the winning move |
| Missing the opponent's threats | Name the threat, then stop it |
| Hanging pieces | Choose the only safe move among tempting ones |
| Spoiling won positions | Convert the advantage against the engine |
| Giving up in bad positions | Find the best defence, hold for several moves |
| Blunders under time pressure | Timed sets |
| Moving too fast | Positions where the obvious move is wrong, mixed with ones where it is right |
| Weak play in certain openings or structures | Find the plan in that structure |

Puzzles are not labelled with their theme before you solve them, so you have to spot
the pattern as you would in a game.

### 9.4 Adapting
- Failed puzzle types come back sooner (spaced repetition).
- Difficulty follows your success rate.
- Later games show whether the habit has actually reduced; if not, the training for it
  changes.
- Each set says why it was chosen, for example "you missed forks in 9 of your last
  30 games" (illustrative).

## 10. Open source to learn from

| Project | Use | Licence note |
|---|---|---|
| [Stockfish](https://github.com/official-stockfish/Stockfish) | Engine | GPL v3 |
| [stockfish.js](https://github.com/nmrugg/stockfish.js) | Browser build | GPL v3 |
| [Chesskit](https://github.com/GuillaumeSD/Chesskit) | Reference for review UI and Chess.com import | AGPL-3.0: copying its code makes this project AGPL |
| [chess-openings](https://github.com/lichess-org/chess-openings) | Opening names and Theory moves | Check before bundling |
| [react-chessboard](https://github.com/clariity/react-chessboard) | Board | Check before bundling |

Default: write our own code and read Chesskit only for ideas. If the site is made
public, ship the Stockfish source link and licence. Use open-licensed piece art and our
own badge icons and name, not Chess.com's.

## 11. Phases

Each phase ends with something you can use.

| Phase | Work | Done when |
|---|---|---|
| 0. Setup | Repo, Docker, CI, engine install, speed benchmark | Stockfish answers from the server; time per position is measured |
| 1. Import | Sync, database, game list, board preview | All your games are browsable |
| 2. Core analysis | Engine pool, queue, basic labels, accuracy, Theory | A game can be analysed and saved |
| 3. Review UI | Screen from your screenshot, summary, graph | Feels like a game review |
| 4. Explore | Side lines with live WASM feedback, plan arrows, check my plan, best move button | Try any move and get a label and reason; draw and save arrows; get a verdict on a plan; reveal the best move |
| 5. Smart labels | Brilliant, Critical, tactic detectors, explanations, key moments, show threats, calibration | Agreement targets measured and met or reported |
| 6. Insights | Aggregates and dashboard, bulk analysis, opening repertoire | Weak areas are listed with evidence |
| 7. Training | Weakness profile, puzzle selection and generator, puzzle formats, spaced repetition | Each daily set names the habit it targets and uses no position from your games |
| 8. Extras | Guess first, play it out, thought notes, weekly report, opponent preparation | Each works on real games |
| 9. Ship | Login, hosting, backups, mobile layout | Runs online |

Testing: unit tests on the classifier and every tactic detector with known positions,
a fixed set of reference games to catch label changes, and browser tests for the
review and explore flows.

## 12. Decisions and open questions

Decided:
- Multiple users, each with their own login; up to 5 Chess.com usernames per user
- First username: Zephyrus02 (mostly rapid, rated around 600)
- Runs on the Mac first, ready to host later

Open (default in brackets):
1. Explanations: built-in rules only, or also an LLM for richer text? [rules only]
2. Can you provide the label count table from 10 or so of your Chess.com reviews? [helpful for phase 5]
3. Any plan to open-source or sell it? [personal and friends]
4. Before going online: email verification and password reset need an email service.
