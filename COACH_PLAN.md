# Plan: a personal chess coach chat

**Goal:** ask "I'm weak in endgames", and the coach searches all your games, proves what is wrong with examples from them, teaches it and drills you.

## How it works
- A Coach page, plus "Ask the coach" on the review screen (it knows the game and move you are on).
- The model decides what to look up and explains it. Stockfish and our code supply every chess fact.
- The model never writes screen code. It calls typed tools, and the server builds the A2UI messages after checking each position and move.

## Coach tools
- **Your games:** search all of them by phase, opening, colour, result, time trouble or material ("rook endings where you were winning").
- **One game or position:** moves, saved analysis, fresh Stockfish lines, threats.
- **Patterns:** weakness statistics, openings played, rating trend.
- **Teaching:** puzzles by theme, example positions, opening lines, a short list of endgame and strategy lessons that we write.
- **Memory:** your goals, what was taught, drill results.

## What appears in the chat (A2UI)
- Board with arrows, a line that plays itself, "find the move" puzzle, game card linking to the review, small chart, study plan, quick-reply buttons.

## Tech stack
- **Kept:** TypeScript, React 19, Vite, Tailwind, Fastify, SQLite with Drizzle, Better Auth, chess.js, react-chessboard, Stockfish, the Lichess puzzle sample.
- **Screen:** `@a2ui/react` and `@a2ui/web_core` with our own component catalog, on protocol v0.9. The React package doesn't export v1.0 yet. It needs `zod` 3.
- **Model:** Claude Opus 5.6 through `@anthropic-ai/sdk`, effort set explicitly, with refusal fallbacks on. It requires 30-day data retention.
- **Agent:** Claude Managed Agents (beta). Anthropic runs the loop and keeps session history until deleted; our server runs the tools. Built-in web and shell tools stay off.
- **Async tools:** on, so a long engine search doesn't freeze the chat. This can add cost; they can be set to "disabled".
- **Streaming:** server-sent events from Fastify to the page.
- **Alternative agent setup:** the Messages API with our own loop, if you want chat history kept only in your database.

## Build order
1. **Game index:** analyse all games (only 2 of 1,305 are analysed in the local database; roughly 5 hours on your Mac), then tag phases, material and missed chances. No AI cost.
2. **Trial run:** one question, one tool, one A2UI board, to prove the pieces fit.
3. **Coach tools and chat:** saved conversations, streaming, stop button.
4. **Interactive teaching:** puzzles and lines in the chat; the coach sees your answers.
5. **Training plans and memory:** follow-ups that check whether you improved.
6. **Quality and limits:** about 30 test questions, checks that quoted moves are real and legal, per-user daily spending cap.

## Cost and risks
- You need an Anthropic API account, billed by usage. A rough guess is $0.10 to $0.50 per detailed question on Opus 5.6, plus session runtime. We measure it in step 2.
- Claude Sonnet 5.6 costs half as much per token, if Opus proves too dear.
- Engine facts are reliable; general strategy advice can still be wrong, which step 6 samples.
- Your games and questions are sent to Anthropic.

## Decide before I start
- Opus 5.6 (best) or Sonnet 5.6 (cheaper), or another provider?
- Managed Agents, or our own loop on the Messages API?
- Just for you, or for other users too (who then pays)?
