---
title: 'Du podium au récap'
type: feature
ticket: 2
created: 2026-12-07
status: built
baseline_revision: a1180acb7beeb082fad355a88e21125aa31e2d7d
route: full
route_source: auto
risk: low
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
followup_review_recommended: false
context:
  - _bmad-output/initiative-quizz-livit/tickets/epic-player-recap/contract.yaml
  - _bmad-output/initiative-quizz-livit/tickets/epic-live-game-loop/contract.yaml
  - _bmad-output/initiative-quizz-livit/ux-system-quizz-livit/EXPERIENCE.md
  - _bmad-output/initiative-quizz-livit/ux-system-quizz-livit/DESIGN.md
  - _bmad-output/initiative-quizz-livit/arch-spine-quizz-livit/arch-spine-quizz-livit.md
warnings: []
deferred: []
---

<intent-contract>

## Intent

**Traces:** E04-REQ-04, E04-REQ-05, INV-5, INV-6

**Problem:** E03's podium push reaches `/play` but the end screen is a bare stub — no « Voir mon récap » road, and a page reload during/after the podium 409s the restore and dead-ends on the French no-game screen with the rank lost.

**Approach:** Give the end screen its rank (« Tu termines 3e ! ») and the recap CTA; on (re)connect during the podium phase the server replays the podium push (per-participant `you.rank`, mirroring E03's reveal replay), and `/play` keeps listening after a 409 restore so a post-end reload resyncs onto rank + CTA instead of a dead screen.

## Boundaries & Constraints

**Always:** INV-5 — the replay keys on the uuid the stream was tagged with and the CTA rides the localStorage uuid (nothing retyped); INV-6 — French tutoiement on the end screen; the podium payload shape stays exactly E03's contract (`{ top3, you?: { rank } }`).

**Never:** no `/admin` or `/host` changes (`HostApp.tsx` byte-identical — the replay goes to tagged player connections only, nothing host-side changes); no `live.ts` changes (the advance state machine stays byte-identical — the replay builder copies its ranking query, recap.ts precedent); no contract.yaml edits; no recap screen changes (E04-S1 owns `/play/recap`, ref 4.1); no new npm dependencies; no browser e2e.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| E04-REQ-04 | PODIUM_PUSH | podium event on a seated player's stream | end screen shows « Tu termines N>e ! » + « Voir mon récap » | No error expected |
| E04-REQ-04 | CTA_TAP | « Voir mon récap » tapped | SPA navigates to /play/recap — nothing retyped (INV-5) | No error expected |
| E04-REQ-05 | RELOAD_AFTER_PODIUM | fresh SSE connection after the game ended, uuid of a participant | `game` snapshot (status ended, phase podium) then a podium replay carrying `you.rank` — the value the live push carried | No error expected |
| E04-REQ-05 | RELOAD_NON_PARTICIPANT | well-formed uuid that never joined, after the game ended | snapshot only, no podium replay — the no-game screen stays | No error expected |
| E04-REQ-05 | MULTI_GAME_SEAM | same uuid joins and plays a second game after the first ended | recap matches the NEW game (latest participant row): quiz, rank = its podium push, questions | No error expected |
| INV-5 | RELOAD_MID_GAME | page reload while a game runs (status running) | the French no-game screen stays (today's behavior unchanged) | No error expected |

</intent-contract>

## Code Map

- `src/server/stream.ts` -- add `podiumPayload(db, game, playerUuid)` beside `revealPayload`: the replay-only podium builder; ranking SQL copied verbatim from live.ts's advance block (recap.ts precedent — live loop untouched).
- `src/server/join.ts` -- the `/api/stream` connect block already replays `reveal` (E03-REQ-24); add the podium replay right after it for tagged player connections when `game.phase === 'podium'`.
- `src/web/PlayApp.tsx` -- EndScreen (rank line + CTA), a `resync` flag set in boot's NO_OPEN_GAME branch, the stream effect opens on `seated || resync`, the game listener ignores snapshots while unseated, and an early `if (end)` render so the end screen works unseated.
- `src/web/styles.css` -- end-screen CTA spacing only if the existing `.stub` + `button.primary` leave a gap.
- `src/server/recap.test.ts` -- extend with the two E04-4.2 tests + the `sseReader`/`within`/`nextEvent` trio copied from live.test.ts (file-local helpers there).
- `src/server/live.ts` -- REFERENCE ONLY: the podium push block (advance, `status = 'ended'`) is the payload source being mirrored; never modify.
- `src/web/RecapApp.tsx` -- REFERENCE ONLY: the CTA's destination, complete since 4.1; fetches by localStorage uuid.
- `src/web/App.tsx` -- REFERENCE ONLY: `usePathNav` re-reads the path on `popstate` — the SPA-navigation seam the CTA uses.

## Tasks & Acceptance

**Execution:**
- [x] `src/server/stream.ts` -- add `podiumPayload(db, game: {id}, playerUuid): PodiumEvent | null` -- one replay builder: the participant ranking (same query as live.ts's advance), top3 mapping, `you.rank` for the tagged uuid, `null` when the uuid is not a participant (the replay must not lift a stranger onto the end screen).
- [x] `src/server/join.ts` -- after the reveal replay: `if (game.phase === 'podium' && playerUuid !== null)` send `podiumPayload` when non-null -- the connect-time resync (snapshot first, podium second — the contract's ordering).
- [x] `src/web/PlayApp.tsx` -- EndScreen: « Tu termines {ord} ! » (rank) or « C'est fini ! » fallback + « Bravo à tous ! » + primary button « Voir mon récap » navigating via pushState + synthetic popstate; boot's NO_OPEN_GAME branch sets `resync`; stream effect opens on `seated || resync`; game listener returns early when `!seated` except clearing `end` on a lobby snapshot; early `if (end)` render with the reconnect overlay.
- [x] `src/web/styles.css` -- checked: no change needed — the existing `.stub` layout and `button.primary` token (48px magenta pill, Ink on Neon) cover the CTA exactly.
- [x] `src/server/recap.test.ts` -- test 1 (RELOAD_AFTER_PODIUM + NON_PARTICIPANT): scripted game to podium, fresh connections per player assert snapshot(podium) then podium `you.rank` matching the standings, and no replay for a never-joined uuid nor for the host. Test 2 (MULTI_GAME_SEAM): play game 1 to podium (recap = game 1), then a second game on a different quiz with the same uuid (recap = game 2, rank equal to game 2's podium `you.rank`).

**Acceptance Criteria:**
- E04-REQ-04: WHEN the podium event arrives on a seated player's stream, the end screen shall show their personal rank in French and a « Voir mon récap » call-to-action.
- E04-REQ-04: WHEN the CTA is tapped, the app shall open /play/recap keyed by the localStorage UUID with nothing retyped.
- E04-REQ-05: WHEN a participant's connection (re)opens after the game ended, the server shall send the podium-phase snapshot then a podium replay whose `you.rank` equals the live push's.
- E04-REQ-05: WHEN the same uuid plays a later game, the recap shall describe that later game — never an earlier one.
- INV-6: the end screen shall display only French, tutoiement.

## Implementation Notes

- Decision (headless, step-03): this harness exposes no subagent-spawning tool and the orchestrator dispatched this session as the implementation subagent itself — the full-route handoff is therefore executed in-session (the oneshot contract) while keeping the full-route rigor: staged diff review, matrix test audit, and the step-04 review pass still run.
- Files touched: `src/server/stream.ts` (+31), `src/server/join.ts` (+10 −1), `src/web/PlayApp.tsx` (+45 −6), `src/server/recap.test.ts` (+340 −1). `src/server/live.ts`, `HostApp.tsx`, `App.tsx`, `RecapApp.tsx`, `styles.css` and both contracts stay byte-identical (verified against the baseline diff).
- Surprise: none. The `game` snapshot never carries a personal rank (E03 contract), so the connect-time podium replay is the one mechanism that resyncs both recovery cases (stream blip spanning the push, full page reload) without touching any contract.
- styles.css task resolved to "no change needed" — recorded in Tasks & Acceptance.

## Plan Change Log

## Review Triage Log

### 2026-12-07 — Review pass
- verdicts: 5 findings — high 0, medium 0, low 5, false 0, maybe-false 0
- findings:
  - `[low]` `[reject]` Third copy of the podium ranking query (live.ts advance, recap.ts, stream.ts podiumPayload) can drift — the story's boundaries forbid touching the live loop (recap.ts set the copy precedent) and test 2 pins replay == live push == recap rank, so a drift fails CI; the duplication is the intent's chosen path, not a defect to patch.
  - `[low]` `[reject]` An unseated resync phone (never played) holds one idle SSE connection on the no-game screen — one idle connection is the design load anyway (EventSource is the one transport), and conditional tear-down after the first snapshot would add state for no user-visible gain.
  - `[low]` `[reject]` The CTA tap (E04-REQ-04 second row) has no automated coverage — browser e2e is banned by the story's constraints and the story's own verification marks it Manual; the SPA navigation is two platform calls verified by tsc and the build.
  - `[low]` `[reject]` On a reload after the podium the French no-game screen can flash for ~100 ms before the podium replay swaps in the end screen — transient and self-correcting; holding « Connexion… » until the first snapshot would delay the honest no-game screen for never-played visitors and add timeout complexity for a cosmetic blink.
  - `[low]` `[reject]` A first-time visitor arriving mid-game still sees « Aucune partie n'est ouverte pour l'instant. » — pre-existing E02 restore semantics, unchanged byte-for-byte by this diff; the story scopes the change to /play's podium/end handling only, and the plan's RELOAD_MID_GAME matrix row pins today's behavior deliberately.

## Design Notes

- One resync mechanism serves both recovery cases: an EventSource blip spanning the push, and a full page reload after the end. The reload works because boot's NO_OPEN_GAME branch keeps listening (`resync`) instead of dead-ending; snapshots stay ignored while unseated so a mid-game reload keeps today's no-game screen, and only a podium event carrying `you` (a participant of the ended game) lifts the phone onto the end screen.
- The replay mirrors the reveal replay one-to-one (same block, same ordering rule: snapshot first). The builder is copied, not extracted, from live.ts — this story must not touch the live loop; test 2 pins replay rank == recap rank so the copies cannot drift silently.
- The CTA navigates SPA-style (`history.pushState` + synthetic `popstate`, which `usePathNav` already listens for): instant swap, no full reload — RecapApp then does its own single fetch (snappiness is the product requirement).

## Verification

**Commands:**
- `node --test src/server/recap.test.ts` -- expected: the 4.1 matrix tests and the two new E04-4.2 tests pass
- `npm test` -- expected: the whole suite stays green (56 pre-existing + new)
- `npm run build` -- expected: `tsc --noEmit` and `vite build` succeed

## Auto Run Result

Status: built

Summary: the podium-to-recap road is wired end to end. The end screen (E04-REQ-04) now shows the personal rank — « Tu termines 3e ! » — and a « Voir mon récap » primary button that SPA-navigates to /play/recap keyed by the localStorage uuid (INV-5, nothing retyped). The reload path (E04-REQ-05) works through one new server behavior: on (re)connect during the podium phase the stream replays the podium push to participants with their own `you.rank` (mirroring E03's reveal replay, snapshot first), and /play keeps listening after a restore 409 so the phone lands back on rank + CTA instead of the dead no-game screen. A mid-game reload keeps today's French no-game screen; a stranger (and the host) get no podium replay.

Files changed:
- `src/server/stream.ts` — `podiumPayload`: the connect-time podium replay builder (ranking query copied from live.ts per the recap.ts precedent; null for non-participants).
- `src/server/join.ts` — the /api/stream connect block replays the podium event after the snapshot for tagged player connections when the phase is podium.
- `src/web/PlayApp.tsx` — EndScreen rank line + CTA; `resync` flag keeps the stream open after a restore 409; unseated listeners ignore snapshots except the podium replay (and clear a stale end screen on a new lobby); early end-screen render with the reconnect overlay.
- `src/server/recap.test.ts` — the sseReader trio (copied from live.test.ts), a one-question quiz seeder, and the two E04-4.2 tests.

Review findings breakdown: quick lens — 5 findings, all low, all rejected with recorded reasons (intent-mandated query duplication pinned by tests, one idle resync connection, CTA covered by the story's manual check per its constraints, a ~100 ms no-game flash before the resync swap, pre-existing mid-game visitor message kept by design). Nothing patched, nothing deferred. Follow-up review recommendation: false.

Verification performed: `node --test src/server/recap.test.ts` — 3/3 pass (4.1 matrix + the two new tests); `npm test` — 58/58 pass (56 pre-existing + 2 new); `npm run build` — tsc --noEmit and vite build succeed. Matrix audit: PODIUM_PUSH / RELOAD_AFTER_PODIUM / RELOAD_NON_PARTICIPANT / MULTI_GAME_SEAM covered by the new tests; CTA_TAP and the client-side RELOAD_MID_GAME render are the story's manual checks (browser e2e banned), verified by code inspection and the build.

Residual risks:
- The real-phone walkthrough (tap the CTA on the end screen, reload during the podium, French copy on a 360px paddle) remains the story's manual check for the human.
- The podium ranking query now exists in three copies (live.ts, recap.ts, stream.ts); all three are pinned equal by recap.test.ts test 2, so a silent drift fails the suite.
