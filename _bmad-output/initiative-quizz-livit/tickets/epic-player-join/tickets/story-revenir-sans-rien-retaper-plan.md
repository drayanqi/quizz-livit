---
title: 'Revenir sans rien retaper (E02-S3)'
type: feature
ticket: 3
created: 2026-12-07
status: built
baseline_revision: b460c60745940f997c4b2b54850bb4bb34e27981
route: oneshot
route_source: auto
risk: low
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
  - _bmad-output/initiative-quizz-livit/tickets/epic-player-join/contract.yaml
  - _bmad-output/initiative-quizz-livit/tickets/epic-admin-editor/contract.yaml
warnings: []
deferred: []
---

<intent-contract>

## Intent

**Traces:** E02-REQ-05 E02-REQ-10 E02-REQ-15; INV-5; OKR-1

**Problem:** A player who reloads or drops and reopens `/play` is shown the join form again and must retype name + avatar, even though S1 already shipped the restore endpoint `GET /api/players/me?player_uuid=` (404 unknown, 409 no-game). The client never calls it: E02-REQ-05/10's restore is unrealized on the surface players touch.

**Approach:** On `/play` boot, the client tries the restore first: a `GET /api/players/me` 200 skips the join form entirely and lands the player in the lobby (name/avatar/state from the server, URL moved to `/play/lobby`, then the existing INV-1 preload → ready flow); a 404 (unknown uuid) or 409 (no open game) falls back to today's first-visit / no-game screens. Server API already matches the contract — this story adds the client restore flow and the API-level tests proving the restore, the rejoin upsert and drop recovery.

</intent-contract>

## Tasks & Acceptance

**Execution:**
- [x] `src/web/PlayApp.tsx` -- replace the boot-time `checkGame` (quiz-fetch → join form) with a restore-first `boot`: GET `/api/players/me?player_uuid=` → 200 = restored (set me, fetch `/api/game/quiz`, replaceState `/play/lobby`, state lobby); 409 `NO_OPEN_GAME` = the French no-game screen; anything else (404 unknown uuid, transient) = first-visit path (fetch quiz → join form / no-game). The no-game « Réessayer » button re-runs `boot`. -- E02-REQ-05, E02-REQ-10; the join screen is skipped with nothing retyped.
- [x] `src/server/join.test.ts` -- add API-level tests in the established style: (a) restore by uuid returns name/avatar/ready/game_status after join + ready; (b) a second join with the same uuid leaves exactly one participant row (rejoin upsert — extends the S1 test with the restore round-trip); (c) an unknown uuid on `GET /api/players/me` gets the 404 envelope (fresh-visit treatment) and can then join normally; (d) simulated drop recovery: join + ready, then a returning client restores via me, a fresh SSE connection receives the roster with the same single row, a re-ready keeps one row. -- the story's Verification table, automated at the API level.

**Acceptance Criteria:**
- E02-REQ-05: WHEN `/play` loads with a uuid the server knows, the app shall restore the player's name and avatar without showing the join form.
- E02-REQ-10: WHEN a player with a known uuid returns while the lobby game waits, the app shall land them back in the lobby as the same participant, nothing retyped.
- E02-REQ-15: WHEN the rehearsal runs, the app shall seat 40 clients as ready with no player-visible lag (manual demo; the restore rides the S1 rails — one GET + the existing preload/ready path).
- INV-5: identity stays the localStorage uuid; restore and rejoin never create a second participant row.

## Implementation Notes

- Oneshot route: ~100 lines across two code files, no schema or API change (the contract's restore endpoint is already built and tested in S1), so the plan implements directly.
- The worktree needed `npm ci` (fresh checkout, no node_modules) — lockfile-identical, no dependency change.
- Decision: restore = one `GET /api/players/me` at boot; 200 → lobby (quiz fetched next, URL replaceState'd to /play/lobby), 409 `NO_OPEN_GAME` → the French no-game screen, anything else (404 unknown uuid) → the first-visit join path. The stored uuid is never regenerated on 404 — identity stays the localStorage uuid (INV-5) and the same uuid simply joins.
- Decision: a restore whose quiz fetch fails (game flipped status between the two calls) falls to the no-game screen — « Réessayer » re-runs the whole boot; the mid-live-game restore surface is E03's (story note).
- Decision: no server change at all — `GET /api/players/me` already returns `{ name, avatar_id, ready, game_status }` per the contract; the second-join-upserts case was already covered by S1's «a rejoin updates the row instead of duplicating it» test.
- Files touched: `src/web/PlayApp.tsx` (boot restore flow), `src/server/join.test.ts` (3 new tests: restore, unknown-uuid-fresh, drop recovery with SSE reconnect), plan file.

## Plan Change Log

## Review Triage Log

### 2026-12-07 — Review pass
- verdicts: 0 findings — high 0, medium 0, low 0, false 0, maybe-false 0
- Note: the harness exposes no subagent tool (same as the S1 run); the Quick lens ran in-session by inspection, following the lens prompt (plan + context + AGENTS.md + full diff read; no code modification during review).
- Candidates examined and refuted, none filed: a game-status flip between restore's two GETs falls to the French no-game screen with « Réessayer » (the live-restore surface is E03's per the story note); a restored ready=true badge is server truth and INV-1 still gates the ready report; the join-path comment naming restore as S3's remains accurate; StrictMode double-boot only replays idempotent GETs.

## Verification

**Commands:**
- `npm test` -- expected: all suites green, including the new restore/rejoin/drop tests.
- `npm run build` -- expected: tsc clean, vite build emits dist/web.

## Auto Run Result

Status: built

Summary of implemented change: E02-S3 « Revenir sans rien retaper » — on `/play` boot the client now calls the contract's restore endpoint first (`GET /api/players/me?player_uuid=`): a 200 restores name/avatar/state, skips the join form entirely, moves the URL to `/play/lobby` and rides the existing INV-1 preload → ready flow; a 409 `NO_OPEN_GAME` shows the French no-game screen; a 404 (uuid the server never saw — wiped DB, new event) is treated as a first visit and joins normally with the same stored uuid, which is never regenerated (INV-5). No server, schema or contract change — the S1 endpoint already matched.

Files changed:
- `src/web/PlayApp.tsx` — boot-time restore-first flow replacing the quiz-only check (30 lines net).
- `src/server/join.test.ts` — 3 new tests: restore by uuid (identity + state after ready), unknown uuid = fresh visit (404 envelope, French message, then a normal join), simulated drop recovery (restore + fresh SSE connection sees the single ready row + idempotent re-ready + one participant row).
- Ticket + plan files updated (plan created and finalized; story Notes status line).

Review findings breakdown: 0 findings (Quick lens, run in-session by inspection — no subagent tool in this harness, as recorded in S1). 0 patches, 0 deferred, 0 rejected.

Follow-up review recommendation: false — no patched findings this pass; the only named unverified surface (browser-level reload behavior) is covered by design: the boot flow is a thin composition of API calls each under automated test, and browser e2e is out of scope for this story.

Verification performed: `npm test` — 35/35 pass (32 prior + 3 new, SSE via real sockets); `npm run build` — tsc clean, vite bundle emitted.

Residual risks: a restored player whose game flips out of lobby between the restore's two GETs lands on the French no-game screen until E03's live-restore surface exists (story-note seam); E02-REQ-15 rehearsal proof is a manual demo by design.
