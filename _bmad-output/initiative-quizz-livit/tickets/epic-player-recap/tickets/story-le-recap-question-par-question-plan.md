---
title: 'Le récap question par question'
type: feature
ticket: 1
created: 2026-12-07
status: built
baseline_revision: 33361fa23aa0b7fa7e136354a3cebd223231b2e7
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

**Traces:** E04-REQ-01, E04-REQ-02, E04-REQ-03, E04-REQ-05, E04-REQ-06, INV-5, INV-6, INV-7

**Problem:** After a played quiz a player has no way to relive it question by question — the read path (endpoint, payload, screen) does not exist yet.

**Approach:** Add the read-only `GET /api/recap?player_uuid=` returning the payload exactly per epic-player-recap/contract.yaml (derived from E03's recorded answers and E01's data — no writes), and the `/play/recap` SPA screen keyed by the localStorage UUID: French, tutoiement, 360–430px paddle per DESIGN.md.

## Boundaries & Constraints

**Always:** INV-5 — the recap is keyed by the localStorage UUID, no auth (the uuid IS the credential); INV-6 — the recap screen displays only French, tutoiement; INV-7 — browser only, responsive 360–430px; every non-2xx API answer uses the JSON error envelope `{ error: { code, message } }`; read path only — everything derives from recorded answers (E03) and the quiz data model (E01): no writes, no new tables, no schema change.

**Never:** no `/admin` or `/host` changes and no live-loop edits (`src/server/live.ts` and `src/web/PlayApp.tsx` stay byte-identical); no podium → recap CTA (E04-S2 owns E04-REQ-04); no new npm dependencies; no changes to any contract.yaml; no aggregate/global statistics, no sharing or export; no browser e2e.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| E04-REQ-01 | HAPPY_PATH | GET /api/recap?player_uuid=<seated uuid> after a played quiz | 200: `quiz {id,name}`, `rank`, `score`, one entry per question of the quiz in position order | No error expected |
| E04-REQ-02 | ANSWERED_CORRECT | Question answered correctly, 2nd fastest | entry: answered true, choice_id set, correct true, position_rank 2, points per E03 scoring | No error expected |
| E04-REQ-02 | ANSWERED_WRONG | Question answered wrongly | answered true, correct false, position_rank kept, points 0 | No error expected |
| E04-REQ-06 | MISSED | No answer row for the question (drop, timeout, quiz ended early) | answered false, choice_id null, correct null, position_rank null, points 0 | No error expected |
| INV-5 | UNKNOWN_UUID | GET with a well-formed uuid that never joined | 404 with a French JSON envelope | `{ error: { code, message } }` |
| INV-5 | INVALID_UUID | Malformed player_uuid | 400 INVALID_UUID, French message | JSON envelope |
| AD-4 | RESTART | Recap fetched from a second app instance on the same data dir | Payload identical to the pre-restart one | No error expected |

</intent-contract>

## Code Map

- `src/server/recap.ts` (new) -- the GET /api/recap module (E04): one route, derivation queries only.
- `src/server/app.ts` -- register `recapRoutes` (import + one register call, beside the other epic modules).
- `src/shared/types.ts` -- `RecapQuestion` + `RecapPayload` appended as an E04 section.
- `src/web/App.tsx` -- route `/play/recap` to the recap screen (one condition, before the generic /play branch).
- `src/web/RecapApp.tsx` (new) -- the recap screen: localStorage uuid → one fetch → French list; no SSE.
- `src/web/styles.css` -- recap styles appended, DESIGN.md tokens only.
- `src/server/recap.test.ts` (new) -- the scripted-game tests covering the whole matrix.
- `src/server/live.test.ts` -- REFERENCE for the test helper pattern (seedQuiz/join/answer/advance, `t.mock.timers` on Date); never modify.
- `src/server/stream.ts` -- reference: `personalResult` (the recap's per-question join mirrors it) ; the podium ranking in `live.ts` advance (ORDER BY score DESC, p.joined_at, p.id) is copied verbatim into recap.ts — do NOT refactor live.ts.
- `src/server/join.ts` (`preloadQuiz`) -- the photo_url convention: `/media/photos/{id}` when a photo exists, else null.
- `src/web/identity.ts` (`getOrCreatePlayerUuid`) -- the INV-5 uuid seam the screen keys on.
- `src/web/LivitLogo.tsx` -- the logo fallback for photo-less questions.

## Tasks & Acceptance

**Execution:**
- [x] `src/shared/types.ts` -- add `RecapQuestion` and `RecapPayload` with exactly the E04 contract's payload keys -- one shared shape for server and screen.
- [x] `src/server/recap.ts` -- implement GET /api/recap: uuid regex check (400 INVALID_UUID French), the player's latest participant row joined to its game (404 French envelope when none), rank/score via the podium ordering query copied from live.ts, one LEFT JOIN query for every question in position order with the player's answer (missed → null trio + 0 points), photo_url per preloadQuiz -- the whole read path in one module.
- [x] `src/server/app.ts` -- import and register `recapRoutes` with `db` -- two lines.
- [x] `src/web/RecapApp.tsx` -- the screen: uuid from getOrCreatePlayerUuid, one fetch on mount, French loading/404/error stubs, header (wordmark + quiz name + rank/score line like « Tu termines 2e — 1 493 pts »), one card per question (photo or LivitLogo, text, result line « Bonne réponse — 2e » / « Raté — 2e » / « Pas de réponse — 0 pt ») -- ord/points helpers defined locally (precedent: SHAPES is duplicated in App.tsx and PlayApp.tsx).
- [x] `src/web/App.tsx` -- route `/play/recap` to RecapApp -- one condition.
- [x] `src/web/styles.css` -- append recap styles from DESIGN.md tokens (surface-raised cards, success/danger/ink-secondary results).
- [x] `src/server/recap.test.ts` -- scripted 3-question game, 3 players, mocked Date: full-payload deepEqual (exact keys, question order, rank/score math), wrong-answer entry, missed entries (incl. a question the quiz never reached), unknown + malformed uuid envelopes, read-only assertion (answer rows and game row unchanged), AD-4 restart payload equality.

**Acceptance Criteria:**
- E04-REQ-01: WHEN a client GETs /api/recap with a seated player's uuid, the server shall return 200 with one entry per question of that player's quiz in position order, each entry carrying exactly the contract's keys.
- E04-REQ-02: WHERE the player answered, the entry shall show correct true/false, the picked choice_id and position_rank (1 = fastest of that question), with E03's points.
- E04-REQ-06: WHERE the player missed the question, the entry shall carry answered false, choice_id/correct/position_rank null and 0 points.
- INV-5: WHEN the uuid is unknown or malformed, the server shall answer 404/400 with a French JSON envelope and mutate nothing.
- AD-4: WHEN a new app instance opens the same data dir, the recap payload shall be identical.
- E04-REQ-03 / E04-REQ-05 (manual): /play/recap renders the list in French from the stored uuid with nothing retyped, and a page reload keeps it.

## Implementation Notes

## Plan Change Log

## Review Triage Log

### 2026-12-07 — Review pass
- verdicts: 0 findings — high 0, medium 0, low 0, false 0, maybe-false 0
- findings: none — the quick lens traced the diff against the story, both contracts, the spine, DESIGN.md/EXPERIENCE.md and the surrounding code and reported « None. » (payload keys, E03 rank/score equality, missed-question derivation, INV-5 envelopes, read-only + AD-4 restart coverage, boundary files byte-identical all verified by the lens).
- lens note (not a finding): the latest-participant-row seam (`ORDER BY p.game_id DESC` — a uuid from an earlier game) is implemented as designed but untested; the plan's test list never required it.

## Design Notes

- Rank/score mirror E03's podium exactly: same aggregate (SUM of the participant's answer.points) and same `ORDER BY score DESC, p.joined_at, p.id`; rank = the player's 1-based index. The SQL is copied into recap.ts rather than extracted from live.ts — this story must not touch the live loop; a test pins the math so the two cannot drift silently.
- The player's game = their latest participant row (`ORDER BY p.game_id DESC LIMIT 1`): INV-4 keeps one game at a time, and a uuid from an earlier game still gets that game's recap.
- No game-status gate on the endpoint: the contract derives everything; mid-game the payload honestly reflects answered-so-far. Keeps the endpoint derivation-only (read path rule).
- Missed questions derive from the LEFT JOIN producing no answer row — nothing is written at recap time (contract rules; E03 wrote no row for a miss).
- The screen holds no stream and no live state: one fetch on mount keyed by getOrCreatePlayerUuid (INV-5 seam with E02's restore — nothing retyped).

## Verification

**Commands:**
- `node --test src/server/recap.test.ts` -- expected: every new test passes
- `npm test` -- expected: the whole suite stays green (55 existing + new)
- `npm run build` -- expected: `tsc --noEmit` and `vite build` succeed

**Manual checks:**
- `npm run build` then serve the app and GET `/play/recap` with `accept: text/html`: the SPA shell is served (client route fallback), and the screen's French strings/result triads match DESIGN.md/EXPERIENCE.md — headless stand-in for the story's manual check, recorded as a residual risk for the human walkthrough.

## Auto Run Result

Status: built

Summary: the E04 read path landed end to end — `GET /api/recap?player_uuid=` derives the contract payload (quiz, rank, score, every question in position order with answered/choice_id/correct/position_rank/points, missed → null trio + 0 points) from E03's recorded answers with zero writes, and `/play/recap` renders it in French on the 360–430px paddle, keyed by the localStorage UUID with nothing retyped.

Files changed:
- `src/server/recap.ts` (new) — the read-only recap endpoint: uuid validation, latest participant seat, podium-identical rank/score query, one LEFT JOIN over the quiz's questions.
- `src/server/recap.test.ts` (new) — the scripted-game matrix test: full-payload deepEqual ×4 (mid-game, Léa, Karim, Anaïs), wrong answer, misses incl. a never-opened question, unknown/malformed uuid envelopes, read-only assertions, AD-4 restart equality.
- `src/web/RecapApp.tsx` (new) — the recap screen: one fetch, French stubs, rank/score summary, per-question card with the result triad.
- `src/shared/types.ts` — `RecapQuestion`/`RecapPayload` exactly per contract.
- `src/server/app.ts` — registered `recapRoutes` (read path, beside the other epic modules).
- `src/web/App.tsx` — routed `/play/recap`.
- `src/web/styles.css` — recap card/result styles from DESIGN.md tokens.

Review findings breakdown: quick lens — 0 findings, nothing patched, nothing deferred, nothing rejected. Follow-up review recommendation: false (no patched entries).

Verification performed: `node --test src/server/recap.test.ts` (matrix test passes), `npm test` — 56/56 pass (55 pre-existing + 1 new), `npm run build` — tsc + vite succeed; headless manual check — the built app serves the SPA shell for `GET /play/recap` (accept: text/html) and returns the French 400/404 JSON envelopes on the live endpoint.

Residual risks:
- The real-browser walkthrough (E04-REQ-03/05: French list from the stored uuid, reload persistence, responsive rendering) is the story's manual check and remains for the human — stood in for headlessly as the plan specifies.
- The latest-participant-row seam (a uuid from an earlier game gets that game's recap) is implemented as designed but untested; not required by the plan's test list.
