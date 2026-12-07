---
title: 'Quarante joueurs, zéro rupture'
type: feature
ticket: '3'
created: '2026-12-07'
status: built
baseline_revision: '0593178383d9d20340d81058e4017fb6a55002d1'
route: full
route_source: auto
risk: medium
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

**Traces:** E03-REQ-18, E03-REQ-21, E03-REQ-23, E03-REQ-24; INV-2, INV-5 (through the restore path, with E02-REQ-10); OKR-1

**Problem:** The loop has no rehearsal proof: a restart mid-question leaves a past-due window stuck open (nothing pushes the reveal on startup), a stream blip that swallows the reveal event strands the phone on the question view with no resync and no reconnect overlay, and nothing demonstrates 40 concurrent clients or audits the INV-2 wire.

**Approach:** Harden the existing machine — a startup restore step fires a past-due reveal (E03-REQ-23), the connect sequence replays the current `reveal` so every (re)connect lands on the live truth (phones on the reveal with their result, host on the aggregate), the phone gains the « Reconnexion… ton score est gardé » overlay on EventSource error, and automated tests prove a 40-question × 40-client full quiz over real sockets with a request-log INV-2 audit.

## Boundaries & Constraints

**Always:** INV-2 (while a question is live the only client-initiated requests are POST /api/answers and host advance — audit proves it over real sockets); restore reads only what stories 1–2 already persist (no new tables, no schema change); JSON error envelope; French player text (INV-6 — overlay text exactly « Reconnexion… ton score est gardé », no retry button); SSE payload keys exactly per contract.yaml (the replay is a standard `reveal` event, snapshot still sent first on every connect); one reveal path (the replay reuses the same reveal builder as broadcast).

**Never:** redesign 3.1's state machine or 3.2's scoring (extend only — same UPDATE-then-broadcast steps, parameterized); any `/admin` route or E01/E02 contract change (the replay lands in join.ts's stream handler but is E03 event vocabulary; snapshot-first rule untouched); new npm dependencies; browser e2e; recap (E04); a server-side per-question timer for the normal window end (the host screen's auto-advance stays the fallback — only the restart restore judges past-due, once, at startup).

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| E03-REQ-18 | Kill mid-question (answers recorded), restart on same data dir | app A closed in phase `question` with answer rows; app B opens the same SQLite | Game row intact (status/phase/question/window); answers intact; scores correct; host GET /api/host/game shows the restored state; INV-4 still refuses a second game | — |
| E03-REQ-23 | Window elapsed while the process was down | app B built with `question_reveal_at < now` | Phase flips to `reveal` at once during startup (no host action), correct choice persisted; clients receive it via the connect snapshot + `reveal` replay | No reveal when the window is still open (host timer stays the trigger) |
| E03-REQ-18 | Kill mid-lobby, restart | participants with mixed ready states | Lobby intact: roster + ready states preserved, joins and ready reports still work | — |
| E03-REQ-24 | Stream (re)connect during `reveal` | player-tagged stream opens | `game` snapshot first, then a `reveal` replay with that player's `result` (absent = missed); host connection gets the aggregate | No replay when phase is `question`/`lobby`/`podium` (snapshot already lands those) |
| E03-REQ-24 | Stream (re)connect during `standings` | player-tagged stream opens (host: not) | `reveal` replay so the phone shows what unbroken phones show (reveal stays up between questions); the host gets no replay (it is already past reveal) | — |
| E03-REQ-24 | EventSource drops mid-question | `error` on the phone's EventSource | Full-screen overlay « Reconnexion… ton score est gardé », no retry button; auto-dismisses on `open`; the resync keeps the locked answer for the same question (3.2 patch) and lands on the current truth | — |
| E03-REQ-21 | 40 concurrent clients, full ~40-question quiz | 40 SSE connections, 40 correct answers per question (arrival positions 1..40) | Every answer 200; all-answered reveal fires on the 40th; standings consistent (40 rows, descending); podium top3 + personal rank; whole quiz completes in seconds with no lagging POST | Per-POST latency bounded; suite stays ≤ ~30 s |
| INV-2 | Traffic audit across the live window | request log from `app.server` between first `question_open` and `podium` | Only POST /api/answers and POST /api/host/game/advance appear (exact counts: 40×40 answers, 80 advances); everything else rides SSE | Any other request fails the test |

</intent-contract>

## Code Map

- `src/server/stream.ts` -- the hub + shared snapshot builders (`gameSnapshot`, `scoreRows`, `latestGame`). MOVE `questionPosition`, `correctChoiceId`, `personalResult` here from live.ts and add `revealPayload(db, game, playerUuid|undefined)` returning the contract's RevealEvent payload (or null when no current question / INV-3 broken). stream.ts is the established home of cross-module snapshot builders — no join↔live import cycle.
- `src/server/live.ts` -- hoist `revealQuestion` to a module-level `(db, hub, game)` function (same UPDATE + `broadcastEach`, chunks now built via `revealPayload`); inner call sites pass `db, hub`. ADD exported `restoreLiveGame(db, hub)`: latest game; only when `status='running' && phase='question' && question_reveal_at <= now` → `revealQuestion`. Do not touch openQuestion/advance/answers logic beyond the call-site parameterization.
- `src/server/app.ts` -- one line after registering liveRoutes: `restoreLiveGame(db, hub)` (runs inside buildApp, so tests get it free; broadcast reaches zero clients at startup — the connect resync carries it to clients).
- `src/server/join.ts` -- in the `/api/stream` handler, after the `game` snapshot send: when `phase === 'reveal'` or (`phase === 'standings'` and not host), `hub.send(raw, hub.event('reveal', revealPayload(db, game, playerUuid ?? undefined)))`. Import from stream.ts (already imports gameSnapshot/latestGame) — no new dependency direction.
- `src/web/PlayApp.tsx` -- in the stream effect: `source.onopen` → hide overlay, `source.onerror` → show it; render the overlay (role=status, French, no button) in the seated branch; the `reveal` handler rebuilds LiveState when null or a different index (standings-phase fresh connect), otherwise keeps 3.2's merge.
- `src/web/styles.css` -- `.reconnect-overlay`: fixed inset-0 scrim over `--surface-base` (~88%), centered column, `--ink` text, `--cyan` accent (connection color per DESIGN.md), z-index above play content.
- `src/server/live.test.ts` -- extend with the S3 section (helpers `tempDir/seedQuiz/createGame/startGame/advance/join/answer/gameRow/answerRows/correctChoiceAt/choiceAt/withServer/sseReader/within/nextEvent` already there; restart tests follow the two-app one-dir pattern of the existing AD-4 tests; mock-timer tests use `t.mock.timers.enable({ apis: ['Date'] })`).

## Tasks & Acceptance

**Execution:**
- [x] `src/server/stream.ts` -- move the three reveal helpers in, add `revealPayload` -- one reveal builder shared by broadcast and connect replay
- [x] `src/server/live.ts` -- parameterize `revealQuestion`, add `restoreLiveGame` -- E03-REQ-23 (AD-4), no machine redesign
- [x] `src/server/app.ts` -- call `restoreLiveGame` at build -- the restore runs on every process start
- [x] `src/server/join.ts` -- connect-time `reveal` replay (phones: reveal/standings; host: reveal only) -- E03-REQ-24 resync onto current truth
- [x] `src/web/PlayApp.tsx` + `src/web/styles.css` -- reconnect overlay + reveal rebuild on resync -- E03-REQ-24, EXPERIENCE State Patterns
- [x] `src/server/live.test.ts` -- lobby-restart, past-due-restore + resync, 40-client full quiz with INV-2 audit -- every automated matrix row

**Acceptance Criteria:**
- E03-REQ-18: WHEN the app process restarts mid-game or mid-lobby, the server shall restore game, question state, participants and recorded answers from SQLite with no new tables.
- E03-REQ-23: WHEN a question's window elapsed during an outage, the server shall push its reveal at once on startup (phase `reveal` persisted before any request) and every reconnecting client shall land on it.
- E03-REQ-24: WHEN a phone's stream reconnects, the app shall show « Reconnexion… ton score est gardé » while down, dismiss it on return, and resync onto the live question or the current reveal without losing the locked answer.
- E03-REQ-21 (load): WHEN 40 concurrent clients run a full ~40-question quiz over real sockets, every answer shall register 200 and the quiz shall complete with consistent standings and podium in seconds (OKR-1 Passable rehearsal simulation).
- INV-2: WHILE the question window spans a full quiz, the request log shall contain only answer POSTs and host advances (exact counts asserted).

## Implementation Notes

- Route deviation (headless): this harness exposes no synchronous subagent mechanism (only detached automation prompts, which the workflow forbids), so the full-route handoff and the step-04 quick lens were executed in-session against the plan — the same deviation story 3.2 recorded. The verify steps (unified diff since baseline, verification commands, matrix test audit) all ran normally.
- Decisions: (1) the reveal replay rides the connect sequence right after the `game` snapshot — phones get it for phases `reveal` AND `standings` (the reveal is the phone's between-questions view, per 3.2's design), the host only for `reveal` (it is already past it during standings, else it would regress off the standings screen); (2) no `question_open` replay on connect — the snapshot alone lands the phone on the question view (current truth) and a replay would rebuild the LiveState and wipe the optimistic lock; the countdown stays display-only-absent on reconnect (3.2's note); (3) the three reveal helpers moved to stream.ts (the established shared snapshot-builder module from 3.1) instead of a join→live import cycle; (4) `restoreLiveGame` runs inside `buildApp` — tests get the restore for free, and the startup broadcast reaching zero clients is by design (clients pick it up via the connect snapshot + replay); (5) the 40-client test drives answers/advances over real sockets only (`app.inject` never reaches `app.server`, so the INV-2 audit log holds exactly the live-window traffic by construction) and asserts exact counts (1600 answers, 80 advances) rather than timestamp windows — no clock races; (6) the ~40-question automated rehearsal needs no configurable window: the all-answered early reveal makes every question fire immediately, and the past-due tests use mocked Date.
- The overlay's visual behavior (shows on drop, dismisses on return) is the story's Manual check row (no DOM harness; no new deps allowed) — its server half (the resync landing) is automated.
- Surprise: none — the persisted `question_reveal_at` and the phase machine from 3.1/3.2 made the restore a three-line state check around the existing reveal step.

## Plan Change Log

## Review Triage Log

### 2026-12-07 — Review pass
- verdicts: 2 findings — high 0, medium 0, low 2, false 0, maybe-false 0
- findings:
  - `[low]` `[reject]` the host tab's auto-advance at timer-0 does not re-fire if its advance POST fails mid-blip (the projected screen waits for Space) — pre-existing 3.1 code untouched by this diff; the server's new past-due restore self-heals the outage case to `reveal`, the failed-POST path leaves phase `question` for the host's Space keypress (the designed primary control), and a fix would add re-fire state for no user gain.
  - `[low]` `[carried]` `[reject]` a phone that reconnects mid-question shows an answered count of 0 until the next answer tick — carried from 3.2's review log (same location and claim): the `game` snapshot payload cannot carry the count without a contract change; the overlay and the landing-truth resync (this story's scope) are delivered, and the count self-corrects on the next tick.

## Design Notes

One reveal builder, three consumers (the contract's payload shape stays the single source):

```
// stream.ts
revealPayload(db, {id, current_question_id}, playerUuid) -> RevealEvent | null
// live.ts broadcast (existing path)      // join.ts connect replay (new)
hub.broadcastEach((uuid) => hub.event('reveal', revealPayload(db, game, uuid)))
```

Restore is deliberately startup-only and idempotent-by-state: `running && question && reveal_at <= now → revealQuestion`. A window still open keeps the phase (the host tab's persisted `reveal_at` re-arms its timer and auto-advance — verified: `remainingMs` only drives advance from phase `question`, and `autoAdvanced` is keyed per question index, so a restored reveal never loop-advances).

Reconnect landing truth: snapshot (always first) → replay only when the snapshot cannot express the state (reveal needs `correct_choice_id`/`result`; phones hold the reveal up through `standings`; the host is past it by then).

## Verification

**Commands:**
- `npx node --test src/server/live.test.ts` -- expected: all live tests pass including the new S3 section (restart, past-due, resync, 40-client audit)
- `npm test` -- expected: whole suite green, still ≤ ~30 s
- `npm run build` -- expected: tsc + vite green

**Manual checks (after `npm run dev`):** kill the dev server mid-question and restart — /host and /play land back on the game (past-due → reveal on the phones); cut the network on a phone mid-question — « Reconnexion… ton score est gardé » shows, the question is still locked when the network returns.

## Auto Run Result

Status: built

- Summary: the rehearsal story (E03-3.3). A startup restore step (`restoreLiveGame`) flips a question whose 15 s window elapsed while the process was down straight to `reveal` (E03-REQ-23, AD-4) — phase persisted before any request, no host action; every (re)connect now replays the current `reveal` after the `game` snapshot (phones: reveal + standings, personalized; host: reveal only, aggregate) so a blip that swallowed the event still lands the client on the current truth (E03-REQ-24); the phone shows the full-screen « Reconnexion… ton score est gardé » overlay while its stream is down and dismisses it on return; and the suite now simulates the OKR-1 Passable rehearsal: 40 concurrent SSE clients run a full 40-question × 40-answer quiz over real sockets (819 ms, worst answer batch < 2 s) with arrival positions 1..40, consistent standings and podium, and an INV-2 audit proving the live wire carries only answer POSTs (1600) and host advances (80).
- Files changed: `src/server/stream.ts` (reveal helpers moved in + shared `revealPayload`), `src/server/live.ts` (module-level parameterized `revealQuestion`, new `restoreLiveGame`), `src/server/app.ts` (restore call at build), `src/server/join.ts` (connect-time reveal replay), `src/web/PlayApp.tsx` (reconnect overlay + resync-aware reveal handler), `src/web/styles.css` (overlay styles), `src/server/live.test.ts` (3 new tests + mid-question resync assertions on the existing restart test).
- Review findings breakdown: 0 patches applied, 0 deferred; 2 rejected — 1 low (host auto-advance re-fire after a failed advance POST: pre-existing 3.1 path, self-healing via Space + the new restore) and 1 low carried from 3.2's log (answered count stays 0 until the next tick: contract payload cannot carry it).
- Verification: `npm test` — 55/55 pass (52 pre-existing + 3 new), ~2 s total; `npm run build` — tsc + vite green; matrix audit — every I/O row covered by a passing test (mid-lobby restart, past-due restore + personalized/aggregate replay incl. the standings-phase host negative, 40-client quiz + exact-count INV-2 audit); the overlay visual stays the story's Manual check row.
- Residual risks: the manual checks (kill-and-restart on a real browser, network-cut overlay) were not performed in this headless run — they fold into the Wednesday rehearsal (E03-REQ-21 manual observation); the host auto-advance re-fire gap (rejected finding) remains reachable via a network blip exactly at timer-0, recovered by one Space press.
