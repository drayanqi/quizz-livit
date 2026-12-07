---
title: 'Répondre, scorer, révéler'
type: feature
ticket: '2'
created: '2026-12-07'
status: built
baseline_revision: '7caba28f4134d1889d68829ccdc395c064cfb641'
route: 'full'
route_source: 'auto'
risk: 'high'
review: quick
review_source: pinned
lenses_ran:
  - quick
review_loop_iteration: 0
followup_review_recommended: false
context:
  - _bmad-output/initiative-quizz-livit/ux-system-quizz-livit/EXPERIENCE.md
  - _bmad-output/initiative-quizz-livit/ux-system-quizz-livit/DESIGN.md
  - _bmad-output/initiative-quizz-livit/arch-spine-quizz-livit/arch-spine-quizz-livit.md
  - _bmad-output/initiative-quizz-livit/tickets/epic-live-game-loop/contract.yaml
warnings: []
deferred: []
---

<intent-contract>

## Intent

**Traces:** E03-REQ-07, E03-REQ-08, E03-REQ-09, E03-REQ-10, E03-REQ-12, E03-REQ-13, E03-REQ-17, E03-REQ-21; INV-2, INV-3; OKR-1

**Problem:** The answer table is empty and no player can answer: `/play` stops at the lobby, `POST /api/answers` does not exist, nothing scores, nothing ticks, and the reveal event carries no personal result. The evening's core loop — tap → lock → score → personal reveal — is missing.

**Approach:** A `POST /api/answers` route in `src/server/live.ts` validates, timestamps on the server clock, refuses duplicates/latecomers, scores 500 + round(500 × remaining/15 000), persists the row (AD-4), ticks `answer_count`, and fires the reveal server-side when every joined player has answered (window end stays the host screen's auto-advance fallback from 3.1). The hub gains per-connection personalization so `reveal` carries `{ result }` per player and `podium` its `you.rank`; the phone renders the preloaded question, locks on first tap and shows « 2e — 912 pts » / « Pas de réponse — 0 pt » at the reveal.

## Boundaries & Constraints

**Always:** INV-2 (while a question is live the only client-initiated calls are POST /api/answers and host triggers — the phone fetches nothing mid-question; count and reveal ride the open stream), INV-3 (correctness judged against E01's single marked choice — `choice.is_correct`); JSON error envelope `{error:{code,message}}` on every non-2xx; server clock is the timing authority (`answered_at`, `remaining_ms` — never a client value); scoring exactly 500 + round(500 × remaining_ms / 15 000), wrong/missing = 0; `position` = 1-based arrival order (prior answers + 1); first answer stands; a late answer is refused and writes no row; every answer persisted before any reveal (AD-4); French tutoiement on all player text (INV-6); SSE payload keys exactly per contract.yaml.

**Never:** any `/admin` route or E01/E02 contract change; host-side state-machine redesign (3.1 owns advance — this story only adds the all-answered trigger and reuses the same reveal step); server-side window-end timers (3.3 owns past-due/restore, REQ-18/23/24); recap (E04); no new npm dependencies; no browser e2e; no per-question polling or fetch on the phone (INV-2).

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| E03-REQ-07 | First answer | POST /api/answers {player_uuid, question_id, choice_id}, phase question, before reveal_at | 200; row persisted (AD-4); tile locks client-side, one POST (dup tap guarded client-side + server) | — |
| E03-REQ-10 | Correct at 1 s elapsed | remaining_ms = 14 000 | points = 500 + round(500 × 14 000/15 000) = 967; position 1 | — |
| E03-REQ-10 | Correct at 14 s elapsed | remaining_ms = 1 000 | points = 533; position 2 | — |
| E03-REQ-10 | Wrong choice | choice belongs to question, is_correct = 0 | points 0, still a row (position counts it) | — |
| E03-REQ-08 | Duplicate | same player, same live question, second POST | 409 ALREADY_ANSWERED, French; first row untouched | JSON envelope |
| E03-REQ-09 | Late answer | POST after reveal_at passed (or phase ≠ question) | 409 QUESTION_CLOSED, French; NO row written (missed) | JSON envelope |
| INV-3 | Foreign choice | choice_id of another question | 400 INVALID_CHOICE, French; no row | JSON envelope |
| E02 boundary | Unknown player | player_uuid never joined | 404 NOT_FOUND « Rejoins la partie… » (route is auth-free, identity-keyed — INV-5) | JSON envelope |
| E03-REQ-13 | Count tick | each accepted answer | `answer_count {answered}` broadcast at once | — |
| E03-REQ-11 rule | All answered | answered === joined participants while phase question | server pushes `reveal` at once (no dead wait); host auto-advance stays as window-end fallback | — |
| E03-REQ-12 | Personal reveal | reveal broadcast on player-tagged stream | `result {choice_id, correct, points, position}` for that player; host/aggregate streams get no `result`; missed player → no `result` → phone shows « Pas de réponse — 0 pt » | — |
| E03-REQ-17 | Restart before reveal | app closed after answers, reopened on same SQLite | rows still there; reveal computes their points (advance → standings scored) | — |

</intent-contract>

## Code Map

- `src/shared/types.ts` -- add `AnswerPayload`, `PersonalResult`, `AnswerCountEvent`; `RevealEvent` gains `result?: PersonalResult`, `PodiumEvent` gains `you?: { rank: number }` (contract keys verbatim).
- `src/server/stream.ts` -- hub gains `players: Map<raw, uuid>` + `tagPlayer`/`untagPlayer` + `broadcastEach(chunkFor)` (per-connection payloads — the 3.1-seam personalization); `close()` clears the map. `broadcast`/`rosterChunk` untouched.
- `src/server/join.ts` -- in the `/api/stream` handler: `hub.tagPlayer(raw, query.player)` when the uuid passed the regex; `hub.untagPlayer(raw)` in the existing close handler. Two lines, no behavior change otherwise.
- `src/server/live.ts` -- the core: new `POST /api/answers` (validation order: body types → live question → closed check on `question_reveal_at` server clock → participant → choice-in-question → duplicate → insert → `answer_count` → all-answered reveal); extract `revealQuestion(game)` shared by host advance and the all-answered trigger (same UPDATE + broadcast as 3.1's reveal step, plus per-player `result`); `personalResult()` lookup; podium branch computes `you.rank` from one ordered score query. Reuse `latestGame`/`fullGameRow`/`correctChoiceId`/`questionPosition`/`scoreRows`.
- `src/web/PlayApp.tsx` -- lift the EventSource from `Lobby` to `PlayApp` (one stream, one owner); handle `game`/`question_open`/`answer_count`/`reveal`/`podium`; new `LiveQuestion` component (preloaded question, 4 tile buttons ◆●▲■, optimistic one-way lock + « Réponse enregistrée », local countdown from `reveal_at` — display only, Orange last 5 s) and a minimal end screen with the podium rank; `standings` ignored (the personal reveal stays on screen until the next question).
- `src/web/App.tsx` -- route `/play/live` to PlayApp (one condition).
- `src/web/styles.css` -- play-live styles: tile buttons (Ink on Neon, pressed scale 0.97, locked outline), result banner (Success/Danger), small phone timer ring, answer-count line. Reuse `.tile tile-N`, `.q-display`, DESIGN tokens.
- `src/server/live.test.ts` -- extend (helpers `seedQuiz/createGame/startGame/advance/join/correctChoiceAt/gameRow/withServer/sseReader/within/nextEvent` already there); new tests use `t.mock.timers.enable({ apis: ['Date'] })` for the exact 967/533 numbers (only Date mocked — `within()`'s setTimeout stays real, SSE keeps flowing).

## Tasks & Acceptance

**Execution:**
- [x] `src/shared/types.ts` -- contract shapes for answers + personal reveal + count + podium `you` -- single source for server and SPA
- [x] `src/server/stream.ts` -- player-tagged connections + `broadcastEach` -- per-player payloads without breaking the one-chunk-to-all `broadcast`
- [x] `src/server/join.ts` -- tag/untag players on the stream -- the hub can address a phone
- [x] `src/server/live.ts` -- POST /api/answers + shared `revealQuestion` + `personalResult` + podium `you` -- E03-REQ-07..13, 17, the contract's answer path
- [x] `src/web/App.tsx` + `src/web/PlayApp.tsx` + `src/web/styles.css` -- the paddle: live question, one-way lock, personal reveal, end rank -- E03-REQ-07/12 client half, INV-2/6
- [x] `src/server/live.test.ts` -- the I/O matrix over real sockets + frozen clock -- every automated row

**Acceptance Criteria:**
- E03-REQ-07: WHEN a player taps a tile while a question is live, the client shall lock it instantly with « Réponse enregistrée », POST exactly once, and never re-submit (tap guard client-side; first-answer-stands server-side).
- E03-REQ-08: WHEN a second answer arrives from the same participant for the live question, the server shall refuse it with a French 409 and the first row shall stand unchanged.
- E03-REQ-09: WHEN an answer arrives after `question_reveal_at` (server clock) or while the phase is no longer `question`, the server shall refuse it with a French 409 and write no row.
- E03-REQ-10: WHEN the server scores, a correct answer shall earn exactly 500 + round(500 × remaining_ms / 15 000) (967 at 1 s elapsed, 533 at 14 s) and a wrong or missing answer 0.
- E03-REQ-12: WHEN the reveal fires, a player-tagged stream shall receive `result {choice_id, correct, points, position}`; a player with no answer row shall receive no `result`, and the phone shall render « 2e — 912 pts » / « Raté — 0 pt » / « Pas de réponse — 0 pt » accordingly (French ordinals 1er/2e).
- E03-REQ-13: WHILE a question is live, each accepted answer shall push `answer_count {answered}` on the open stream within a second.
- E03-REQ-17: WHEN the server records an answer, the row (question, choice, time, remaining, points, position) shall be in SQLite before any reveal broadcast, and shall survive a process restart.
- E03-REQ-11 (rule): WHEN every joined participant has answered while the phase is `question`, the server shall push the reveal at once without host action; the host screen's auto-advance at 0 remains the window-end fallback.

## Implementation Notes

- Route deviation (headless): this harness exposes no synchronous subagent mechanism (only detached automation prompts, which the workflow forbids), so the full-route handoff was executed in-session against the plan; the verify steps (unified diff since baseline, verification commands, matrix test audit) and the step-04 review pass all ran normally.
- Decisions: (1) a missed question omits `result` from the reveal payload — the contract marks it optional, and the phone renders « Pas de réponse — 0 pt » from its absence; (2) a wrong answer renders « Raté — 0 pt » (its arrival position exists in the row for E04 but carries no meaning on stage); (3) the podium event now carries the contract's `you: { rank }` per player connection — 3.1's plan note assigned podium/reveal personalization to 3.2's hub design, and E04 consumes the rank; (4) the phone's countdown is display-only and absent on a mid-question reconnect (the `game` snapshot carries no window — S3 owns that overlay); (5) a refused answer (duplicate/late/foreign) unlocks the tile and shows the server's French message — honest over clever; (6) `SHAPES` is now repeated in a third file (App.tsx, HostApp.tsx, PlayApp.tsx) per the existing house pattern — consolidating was not this story's job.
- Test-design note: `t.mock.timers.enable({ apis: ['Date'] })` freezes the server clock for the exact 967/533 numbers while SSE sockets and the `within` guard keep real timers. A silent third joined player (Anaïs) keeps two answered seats from triggering the all-answered reveal in tests that inspect rows mid-question.
- Surprise: none — the empty answer table, the `phase` column and the hub seam from 3.1 landed exactly as its plan promised.

## Plan Change Log

## Review Triage Log

### 2026-12-07 — Review pass
- verdicts: 5 findings — high 0, medium 1, low 3, false 1, maybe-false 0
- findings:
  - `[medium]` `[patch]` PlayApp's `game`-snapshot handler reset the live state on every (re)connect — the server re-sends a `game` snapshot on every connection, so a mid-question stream blip unlocked a locked tile, zeroed the answered count and invited a re-tap the server would refuse. Patched: the handler keeps the state the phone already holds when the snapshot shows the same question; only a fresh or different question rebuilds it, and the one-tap guard became question-scoped so the next question opens the taps again. `npm run build` + 52/52 re-run green.
  - `[low]` `[reject]` after an ALREADY_ANSWERED refusal the phone lets the player re-tap → repeated 409s — self-limiting with honest French feedback each time, reachable only after a mid-question reload; a fix would add state for no user gain.
  - `[low]` `[reject]` the answered count shows 0 for a phone that reconnected mid-question until the next answer — broadcast-only events are the transport's replay property; reconnect recovery is S3's (REQ-24 overlay).
  - `[low]` `[reject]` EndScreen after a reload shows « C'est fini ! » without the rank — the `game` snapshot carries no `you`; the rank rides the podium event and E04's recap consumes it.
  - `[false]` `[reject]` boot GETs during a live question break INV-2 — refuted: they are E02's restore-by-UUID path (INV-5, E02-REQ-05), the sanctioned recovery mechanism; INV-2's settled reading bans polling and per-question fetches, which the loop honors (content preloaded, count and result ride the open stream).

## Design Notes

Personalization rides the hub, keyed by the stream URL's `?player=uuid` (already validated by `PLAYER_UUID_RE` in join.ts):

```
hub.broadcastEach((uuid) => uuid
  ? hub.event('reveal', { index, correct_choice_id, result: personalResult(db, game.id, qid, uuid) ?? undefined })
  : hub.event('reveal', { index, correct_choice_id }));
// no answer row → no `result` key → the phone renders « Pas de réponse — 0 pt » (contract: result?)
```

Scoring at insert time (server clock only): `remaining = Date.parse(question_reveal_at) - Date.now()`, `points = is_correct ? 500 + Math.round(500 * remaining / QUESTION_DURATION_MS) : 0`, `position = COUNT(*) prior rows + 1`. Insert is synchronous better-sqlite3 — persistence-before-reveal is structural (AD-4). The all-answered check compares that same count against `COUNT(*) participant` and calls the same `revealQuestion` the host advance uses — one reveal path, two triggers.

## Verification

**Commands:**
- `npm test` -- expected: all suites pass (52/52 after this story — 45 pre-existing + 7 new)
- `npm run build` -- expected: tsc + vite green
- `npx node --test src/server/live.test.ts` -- expected: the new I/O matrix rows green (frozen-clock scoring, dup/late/foreign refusals, early reveal, restart persistence, missed = no result + 0 pts)

**Manual checks (after `npm run dev`):** two phones on /play → question opens, tap locks with « Réponse enregistrée », count ticks, reveal shows « 1er — 1 000 pts » on the fast phone and « Pas de réponse — 0 pt » on the idle one; no request other than the answer POST in the network tab while the question is live (INV-2).

## Auto Run Result

Status: built

- Summary: the player answer path (E03 story 3.2). `POST /api/answers` records one answer per player per live question on the server clock — French 409s for duplicates (first stands) and latecomers (no row: the honest missed path), 400s for foreign choices and malformed bodies, 404 for unknown uuids — scoring exactly 500 + round(500 × remaining_ms / 15 000) with 1-based arrival position, persisting every row before any reveal (AD-4), ticking `answer_count` on the open stream, and firing the reveal server-side the moment every joined player has answered (the host screen's auto-advance at 0 stays the window-end fallback). The SSE hub gained per-connection personalization: `reveal` carries each answering player's `result {choice_id, correct, points, position}` (aggregate for the host, absent for a missed question) and `podium` carries the contract's `you: { rank }`. The phone renders the preloaded question with four ◆●▲■ tiles, locks optimistically on first tap with « Réponse enregistrée » (one POST, ever — question-scoped ref + state guard), counts down locally from `reveal_at` (display only, Orange last 5 s), and shows « 2e — 912 pts » / « Raté — 0 pt » / « Pas de réponse — 0 pt » at the reveal, then its podium rank.
- Files changed: `src/server/live.ts` (answers route + shared `revealQuestion` + `personalResult` + podium `you`), `src/server/stream.ts` (player-tagged connections + `broadcastEach`), `src/server/join.ts` (tag/untag on the stream), `src/shared/types.ts` (AnswerPayload, PersonalResult, AnswerCountEvent, reveal `result?`, podium `you?`), `src/web/PlayApp.tsx` (stream lifted to PlayApp; LiveQuestion + EndScreen), `src/web/App.tsx` (/play/live route), `src/web/styles.css` (play-live tiles, timer ring, result banner), `src/server/live.test.ts` (7 new tests).
- Review findings breakdown: 1 patch applied (snapshot handler no longer resets in-flight live state on a stream blip; one-tap guard question-scoped); 0 deferred; 4 rejected — 3 low (post-409 re-tap loop, count replay gap, rankless EndScreen reload — each self-limiting or an S3/E04 seam) and 1 false (INV-2 vs E02's restore GETs).
- Verification: `npm test` — 52/52 pass (45 pre-existing + 7 new); `npm run build` — tsc + vite green; every I/O-matrix row has a covering passing test (exact 967/533 under frozen Date, dup/late/foreign refusals with no row, all-answered early reveal with personal vs aggregate payloads, missed = no result + 0 pts, answers-in-SQLite-before-reveal + restart scoring).
- Residual risks: the plan's manual checks (two-phone visual flow, network-tab INV-2 audit) were not performed in this headless run — they fold into the rehearsal (E03-REQ-21, manual by definition); a mid-question blip that also swallows the reveal event leaves the phone on the question view until the next question_open (S3's reconnect overlay owns that path); EndScreen rank after a reload waits for E04.
