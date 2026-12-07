---
title: 'Lancer et dérouler la soirée'
type: feature
ticket: '1'
created: '2026-12-07'
status: built
baseline_revision: 'd0acd32'
route: 'full'
route_source: 'auto'
risk: 'high'
review: quick
review_source: pinned
lenses_ran:
  - quick
lenses_ran: []
review_loop_iteration: 0
followup_review_recommended: false
context:
  - _bmad-output/initiative-quizz-livit/ux-system-quizz-livit/EXPERIENCE.md
  - _bmad-output/initiative-quizz-livit/ux-system-quizz-livit/DESIGN.md
  - _bmad-output/initiative-quizz-livit/arch-spine-quizz-livit/arch-spine-quizz-livit.md
  - _bmad-output/initiative-quizz-livit/tickets/epic-live-game-loop/contract.yaml
  - _bmad-output/initiative-quizz-livit/tickets/epic-player-join/contract.yaml
  - _bmad-output/initiative-quizz-livit/tickets/epic-admin-editor/contract.yaml
warnings: []
deferred: []
---

<intent-contract>

## Intent

**Traces:** E03-REQ-01, E03-REQ-02, E03-REQ-03, E03-REQ-04, E03-REQ-05, E03-REQ-06, E03-REQ-11, E03-REQ-14, E03-REQ-15, E03-REQ-16, E03-REQ-19, E03-REQ-20, E03-REQ-21, E03-REQ-22; INV-2, INV-3, INV-4, INV-6; OKR-1

**Problem:** `/host` is a stub: nothing creates the single game, nothing drives question → reveal → standings → podium, and the projected stage view does not exist. The evening cannot run.

**Approach:** A server `live` module extends the game row (host token, phase, current question + 15 s window, all in SQLite per AD-4), broadcasts the E03 contract's SSE vocabulary on the E02 stream, and gates start/advance behind the per-game host token. A React `/host` surface projects the stage (photo/text/4 tiles/timer, standings, podium) and drives the state machine with Space/→. Player answering/scoring stays with 3.2.

## Boundaries & Constraints

**Always:** INV-2 (live-question client traffic = answers + host triggers only — no polling, no per-question fetches), INV-3 (single correct choice, exposed only at reveal), INV-4 (at most one game; new game only after the previous ended), INV-6 (French, projected screen included); JSON error envelope `{error:{code,message}}` on every non-2xx; ISO-8601 UTC at rest; live state persisted in SQLite (AD-4); SSE event names and payload keys exactly per `contract.yaml` (`game`, `question_open`, `reveal`, `standings`, `podium`; a `game` snapshot is always sent first on (re)connect); POST paths exactly `/api/host/game`, `/api/host/game/start`, `/api/host/game/advance`.

**Never:** player answering/scoring/answer-count (E03-REQ-07..10, 12, 13, 17 — story 3.2; do not create `POST /api/answers`); restart/reconnect robustness (REQ-18/23/24 — story 3.3; no server-side auto-reveal timers); recap (E04); any change to E01/E02 contracts, `/admin` routes, or the join/identity API; host password gate (settled decision: open screen, token on mutating calls only); per-client personalized SSE payloads (hub sends one chunk to all; 3.2 owns personalization).

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| E03-REQ-02 | Game created | POST /api/host/game {quiz_id} with ≥1 question, no open game | 201 `{game_id, host_token}`; game row `status='lobby'`; token returned only here | 400 EMPTY_QUIZ (French) when the quiz holds 0 questions (REQ-22); 404 unknown quiz; 409 GAME_ALREADY_OPEN when a lobby/running game exists (INV-4) |
| E03-REQ-19 | Token gate | start/advance without or with a wrong `host_token` | 403 HOST_FORBIDDEN, French, no state change | GET reads stay tokenless (watch-only host) |
| E03-REQ-05 | Question opens | start (or advance from standings) | `question_open {index, opened_at, reveal_at}` broadcast; `reveal_at − opened_at = 15 000 ms`; persisted on the game row | — |
| E03-REQ-11/15 | Advance chain | advance from question → reveal → standings → next question … last standings | reveal `{index, correct_choice_id}` (INV-3, only choice id, never the quiz payload); standings `{ranking:[{name,avatar_id,score}]}`; podium `{top3}` when the last standings pass; game `status='ended'` | advance in lobby/podium → 409 INVALID_STATE |
| E03-REQ-14 | Interim standings | standings with no answer rows yet (3.2 seam) | ranking = every participant ordered by score (all 0 pts), join order | — |
| AD-4 | Restart | second app instance on the same SQLite dir | GET /api/host/game shows the persisted status/phase/question; INV-4 still enforced; machine continues | 404 NO_GAME when no game row exists |
| E03-REQ-01 | Root URL | GET / | 302 → /play | — |

</intent-contract>

## Code Map

- `src/server/join.ts` -- owns the SSE hub (clients set, send, rosterChunk, broadcastRoster, ping, initial roster). Extract verbatim into a new `src/server/stream.ts` hub shared with `live.ts`; behavior unchanged except: a `game` snapshot is now sent first on every connect (E03 contract), so join.test.ts readers skip it.
- `src/server/db.ts` -- game table gains `host_token TEXT`, `phase TEXT NOT NULL DEFAULT 'lobby'`, `current_question_id INTEGER REFERENCES question(id)`, `question_opened_at TEXT`, `question_reveal_at TEXT`; plus the contract's `answer` table (DDL only — 3.2 writes it). Add pragma-based `ALTER TABLE` for DBs created by E02 (deployed instance keeps its data).
- `src/server/app.ts` -- register `liveRoutes`; add `GET /` → 302 `/play` (explicit route, before the SPA not-found handler).
- `src/shared/types.ts` -- GameStatus/GamePhase, `QUESTION_DURATION_MS = 15_000`, ScoreRow, GameSnapshot, QuestionOpenEvent, RevealEvent, StandingsEvent, PodiumEvent, HostGameView, HostQuizOption (contract payload keys verbatim).
- `src/server/live.ts` (new) -- the four E03 contract POST paths + `GET /api/host/quizzes` (public read: `{id,name,question_count}`) + `GET /api/host/game` (public read: snapshot + roster + full quiz content for projection + `correct_choice_id` ONLY when phase is `reveal`; never `host_token`). Scores = `COALESCE(SUM(points),0)` per participant from the `answer` table (empty → all 0 — the 3.2 seam). Machine transitions UPDATE the game row then broadcast.
- `src/web/App.tsx` -- route `/host` to the new HostApp (replace the Stub branch).
- `src/web/HostApp.tsx` (new) -- token in `sessionStorage['livit:host-token']`; initial `GET /api/host/game` + EventSource `?role=host`; renders setup (quiz picker, giant QR of `window.location.origin + '/play'` via dynamic-imported `qrcode`, live roster, always-enabled « Lancer » with the not-ready warning step), question/reveal (photo large or LivitLogo, text, 4 shape tiles, timer from `reveal_at`, Orange last 5 s, auto-advance at 0), standings, podium (top 3 Gold). Space/→ POST advance only when a token exists. French, DESIGN.md tokens (Stage Purple background, Ink on Neon on tiles).
- `src/web/styles.css` -- host stage styles (big type per DESIGN.md ramp, timer, standings rows, podium gold).
- `src/server/live.test.ts` (new) + `src/server/join.test.ts` (readers skip the `game` snapshot) -- the matrix above, over `fastify.inject` + real sockets.
- `package.json` -- add `qrcode` + `@types/qrcode` (the only new deps, blessed by the task).

## Tasks & Acceptance

**Execution:**
- [x] `src/server/db.ts` -- extend game schema + answer table + ALTER migration -- contract schema, AD-4
- [x] `src/server/stream.ts` (new) + `src/server/join.ts` -- extract the hub, add game-snapshot-on-connect + `broadcastGame` -- one transport, two event owners (AD-3)
- [x] `src/shared/types.ts` -- contract shapes + constants -- single source for server and SPA
- [x] `src/server/live.ts` (new) + `src/server/app.ts` -- live module + registration + root redirect -- the E03 contract
- [x] `src/web/HostApp.tsx` (new) + `src/web/App.tsx` + `src/web/styles.css` -- the stage -- E03-REQ-01/03/04/05/20, INV-6
- [x] `package.json` -- `qrcode` dependency -- QR decision
- [x] `src/server/live.test.ts` (new) + `src/server/join.test.ts` -- the I/O matrix + SSE sequences -- every automated row

**Acceptance Criteria:**
- E03-REQ-01: WHEN the host opens /host and picks a quiz, the app shall show the giant QR of the origin /play URL and the live roster (INV-6).
- E03-REQ-02: WHEN a game exists in lobby/running, a second POST /api/host/game shall be refused with the JSON envelope (INV-4); the empty-quiz creation is refused in French (E03-REQ-22).
- E03-REQ-19: WHEN a mutating host call misses or mismatches the per-game host token, the server shall refuse it (403 envelope) while GET reads stay open.
- E03-REQ-05: WHEN a question opens, the server shall broadcast `question_open` with `reveal_at = opened_at + 15 000 ms` and persist both.
- E03-REQ-11/14/15/20: WHEN the host advances, the server shall push reveal (single correct choice id), standings (full ranking), the next question, and finally the podium with top 3 — one step per call, statuses persisted.
- E03-REQ-16: WHILE a question is live, the host screen shall initiate no request other than advance triggers (all state rides the SSE stream).
- AD-4: WHEN a second app instance opens the same SQLite file, it shall see the live game and refuse a second one.

## Implementation Notes

- Decisions (headless): (1) QR via `qrcode` npm dep, client-side `toDataURL`, dynamic import so /play never downloads it. (2) POST paths follow contract.yaml exactly (`/api/host/game/start`, `/api/host/game/advance`) — the task prose's `/api/host/start` shorthand is superseded by the binding contract. (3) `phase` column added to the game row (the contract snapshot requires it; persisted for 3.3 restore). (4) `GET /api/host/quizzes` + `GET /api/host/game` added as public reads — the host picker cannot use the session-gated /admin list, and the projected view must survive a mid-game refresh. (5) Token lives in sessionStorage: survives reload in the host tab; a watcher tab has none → read-only (no token, no advance calls, even the timer auto-advance). (6) E03-REQ-11's window-end reveal = host screen auto-advance at 0 (EXPERIENCE: "at 0 the host screen auto-flows to reveal"); the all-answered trigger needs the answer count and lands with 3.2. (7) `podium` event carries `{top3}`; per-phone `you`/`result` personalization is 3.2 (hub personalization is that story's design). (8) Reveal fires only on advance here — no server timer (3.3 owns past-due handling; it reads the persisted `question_reveal_at`).
- E02 behavior note: joins still require a `lobby` game, so after start the /play join flow sees the French no-game screen — existing E02 semantics, unchanged.

## Plan Change Log

## Review Triage Log

### 2026-12-07 — Review pass
- verdicts: 2 findings — high 0, medium 0, low 1, false 1, maybe-false 0
- findings:
  - `[low]` `[patch]` HostApp.tsx `game`-event handler merged the snapshot into the current view without refreshing quiz content — a host tab left open across a game switch (new game, possibly another quiz) kept projecting the previous quiz's questions. Patched: the handler now refetches the full host view on every `game` event (rare — one per game creation), so any open tab self-heals; build + full suite re-run green.
  - `[false]` `[reject]` db.ts `answer` DDL sets `NOT NULL` on `remaining_ms`/`points`/`position` where contract.yaml annotates only column semantics — refuted by house precedent: E02 shipped `game.status TEXT NOT NULL` with the same style of contract annotation, and E01/E02 tables apply implementing-story constraints throughout; the column names, types and order match the contract exactly.

## Design Notes

Machine encoding: `status` ('lobby'|'running'|'ended') gates INV-4 and join; `phase` ('lobby'|'question'|'reveal'|'standings'|'podium') is the advance key. Advance is a single UPDATE + broadcast keyed on current phase:

```
question  → reveal:    broadcast reveal {index, correct_choice_id}
reveal    → standings: broadcast standings {ranking}
standings → next? question_open {index, opened_at, reveal_at} : podium {top3} + status 'ended'
```

Broadcast chunk format = `event: <name>\ndata: <json>\n\n`, same as the roster hub. On connect: `retry: 1000`, then `game` snapshot (latest game, any status), then `roster` (when a lobby game exists).

## Verification

**Commands:**
- `npm test` -- expected: all suites pass, including the new live.test.ts matrix
- `npm run build` -- expected: tsc + vite build succeed (HostApp + qrcode types)
- `npx node --test src/server/live.test.ts src/server/join.test.ts` -- expected: the E03 contract and untouched E02 behavior both green

**Manual checks (after `npm run dev`):** /host picker → QR giant and scannable from 3 m; roster fills live; « Lancer » warns with the not-ready count; Space chains question → reveal (correct tile highlighted) → standings → podium; timer Orange in the last 5 s; a second browser tab on /host cannot advance anything.

## Auto Run Result

Status: built

- Summary: the host side of the live loop (E03). `POST /api/host/game` creates the single game and issues the per-game host token (INV-4 refusals, French empty-quiz refusal); `/host` projects the stage — quiz picker, giant QR of origin `/play`, live roster, straggler warning, question/reveal with 15 s timer, standings, podium — driven by Space/→ over the SSE stream; `POST /api/host/game/start` and `POST /api/host/game/advance` walk question → reveal → standings → next/podium, all state persisted in SQLite (AD-4) and pushed on the shared E02 hub; `GET /` redirects players to `/play`. No player answering (3.2), no reconnect robustness (3.3), no recap (E04).
- Files changed: `src/server/live.ts` (new — host endpoints + state machine), `src/server/stream.ts` (new — shared SSE hub + snapshot/scores), `src/server/db.ts` (game columns + answer table + ALTER migration), `src/server/join.ts` (hub extracted, behavior kept), `src/server/app.ts` (hub wiring, live routes, root redirect), `src/shared/types.ts` (E03 contract types, QUESTION_DURATION_MS), `src/web/HostApp.tsx` (new — the stage), `src/web/App.tsx` (/host route), `src/web/styles.css` (stage styles), `package.json` (+`qrcode`, `@types/qrcode`), `src/server/live.test.ts` (new — 8 tests), `src/server/join.test.ts` (readers skip the connect snapshot).
- Review findings breakdown: 1 patch applied (HostApp refetches the host view on `game` events — stale quiz across a game switch); 0 deferred; 1 rejected as false (answer-table NOT NULL constraints vs contract annotations — house precedent).
- Verification: `npm test` — 43/43 pass (35 pre-existing + 8 new); `npm run build` — tsc + vite green; every I/O matrix row has a covering test (creation/INV-4, token gate, 15 000 ms window, full advance chain, interim standings, restart persistence + NO_GAME, root redirect, INV-3 host view).
- Residual risks: the plan's manual checks (visual: QR readability at distance, timer Orange) were not performed in this headless run; story 3.2 must provide the answer-count trigger for the all-answered reveal and per-phone personalization.

