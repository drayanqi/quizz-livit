---
title: "L'arrivée des joueurs (E02-S1)"
type: feature
ticket: 1
created: 2026-12-07
status: built
baseline_revision: 7b900c4c8f83f14a6a4e976cf5ada49b6a811759
route: full
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran:
  - quick
review_loop_iteration: 0
followup_review_recommended: true
context:
  - _bmad-output/initiative-quizz-livit/tickets/epic-player-join/contract.yaml
  - _bmad-output/initiative-quizz-livit/tickets/epic-admin-editor/contract.yaml
  - _bmad-output/initiative-quizz-livit/ux-system-quizz-livit/EXPERIENCE.md
  - _bmad-output/initiative-quizz-livit/ux-system-quizz-livit/DESIGN.md
  - _bmad-output/initiative-quizz-livit/arch-spine-quizz-livit/arch-spine-quizz-livit.md
warnings: []
deferred: []
---

<intent-contract>

## Intent

**Traces:** E02-REQ-01 E02-REQ-02 E02-REQ-03 E02-REQ-04 E02-REQ-06 E02-REQ-07 E02-REQ-08 E02-REQ-09 E02-REQ-11 E02-REQ-15; INV-1 INV-5 INV-6 INV-7; OKR-1

**Problem:** `/play` is a stub: nothing seats a player. The epic needs the participant data model, the join/ready/restore API, the one SSE transport, the quiz preload payload and the 12 locally-authored avatars so a player can land on `/play`, join with name + avatar in one pass, and sit « Prêt » in a fully preloaded lobby.

**Approach:** Extend the E01 scaffold with a `join` server module (game + participant tables per the E02 contract, join/ready/me/quiz/stream routes, in-memory SSE hub) and a `/play` React surface (UUID identity, one-pass join, INV-1 preload then ready report, SSE-fed roster). Avatars are hand-written SVGs in the Vite bundle at `/avatars/a01..a12.svg`.

## Boundaries & Constraints

**Always:** INV-1 (ready only after the SPA shell, 12 avatars and every question image settled; a failed image retried once); INV-5 (UUIDv4 in localStorage, no accounts); INV-6 (player UI French only, tutoiement); INV-7 (responsive 360–430px); the JSON error envelope on every non-2xx; no ORM, integer ids, ISO-8601 UTC; `is_correct` never in a player payload.

**Never:** no change to the quiz/question model, `/admin` routes or `src/server/questions.ts` beyond none — read-only consumer; no host screen, game loop, recap or restore UI (E03/E04/S3 — E02-REQ-05/E02-REQ-10 are S3's); no avatar upload/customization; no new npm dependencies (SSE native, `crypto.randomUUID()`); do not touch `.github/` or `deploy/`; do not switch branches or reword the contracts.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| E02-REQ-01 | DIRECT_LANDING | GET /play (accept text/html) | SPA shell served — client renders the join screen | 404 envelope for non-HTML |
| E02-REQ-02 | FIRST_LOAD | clean localStorage | UUIDv4 stored, reused on next load; corrupt value regenerated | — |
| E02-REQ-03 | ONE_PASS_JOIN | POST /api/join {player_uuid, name, avatar_id} | 201 participant; upsert on (game_id, uuid), rejoin updates and resets ready | 400 envelope on invalid name/avatar/uuid |
| E02-REQ-11 | NO_OPEN_GAME | POST /api/join or GET /api/game/quiz with no lobby game | 409 envelope `NO_OPEN_GAME`, French message | clean refusal |
| E02-REQ-07 | PRELOAD_PAYLOAD | GET /api/game/quiz with lobby game | quiz name + questions (id, position, text, photo_url\|null) + choices (id, position, text); never `is_correct` | 409 when no lobby game |
| E02-REQ-08 | READY_REPORT | POST /api/players/me/ready {player_uuid} | participant ready=1; roster rebroadcast | 404 envelope when unknown |
| E02-REQ-09 | ROSTER_PUSH | join / ready while a client holds /api/stream | `roster` SSE event within 1 s, both times | connection cleanup on close |
| E02-REQ-06 | LOBBY_WAITING | joined, ready not reported | roster row ready=false (« En attente… ») | — |
| E02-REQ-04 | AVATAR_SET | public/avatars listing | exactly a01.svg..a12.svg | — |
| E02-REQ-05 | RESTORE_READ | GET /api/players/me?player_uuid= | { name, avatar_id, ready, game_status } | 404 envelope when unknown |

</intent-contract>

## Code Map

- `src/server/app.ts` -- factory; register the join plugin beside `mediaRoutes` (outside admin auth); not-found already serves the SPA for text/html GETs.
- `src/server/db.ts` -- schema exec: append `game` + `participant` tables verbatim from the E02 contract (`foreign_keys` already ON).
- `src/server/admin.ts` / `questions.ts` -- read-only reference for style: envelope errors, prepared statements, `readId`, plugin scope; DO NOT modify.
- `src/server/admin.test.ts` -- test style to copy: `withApp` temp-dir helper, `app.inject`, REQ-tagged test names.
- `src/web/App.tsx` -- replace the `/play` stub branch with the new play surface component (keep the mini-router).
- `src/web/styles.css` -- DESIGN.md tokens already there; append play styles only.
- `src/web/LivitLogo.tsx` -- logo fallback for photo-less questions (no network fetch needed).
- `src/shared/types.ts` -- add player payload types + `AVATAR_COUNT`.
- `vite.config.ts` -- dev proxy lacks `/api`; add it (same pattern as `/media`).
- `public/avatars/` -- new: the 12 hand-written SVGs, copied to the bundle root by Vite.

## Tasks & Acceptance

**Execution:**
- [x] `src/server/db.ts` -- add `game` (id, quiz_id FK, status, created_at) and `participant` (id, game_id FK, player_uuid, name, avatar_id, ready default 0, joined_at, unique(game_id, player_uuid)) -- E02 contract schema.
- [x] `src/server/join.ts` -- new plugin: POST /api/join (upsert, 409 `NO_OPEN_GAME`), POST /api/players/me/ready, GET /api/players/me, GET /api/game/quiz (no is_correct), GET /api/stream (hijacked raw reply, text/event-stream, no content-length, flushHeaders, initial roster on connect, 25 s comment ping, cleanup on close, `x-accel-buffering: no` for the nginx edge) -- the whole E02 API surface.
- [x] `src/server/app.ts` -- register `joinRoutes` -- one factory line.
- [x] `src/shared/types.ts` -- participant/roster/preload payload types, `AVATAR_COUNT = 12` -- shared shapes.
- [x] `public/avatars/a01.svg..a12.svg` -- 12 distinct cartoonish SVGs (hand-authored, license-clean) -- E02-REQ-04.
- [x] `src/web/identity.ts` -- `getOrCreatePlayerUuid(storage)`: reuse valid stored UUIDv4, else create+store -- INV-5, unit-testable.
- [x] `src/web/PlayApp.tsx` + `src/web/App.tsx` route it for /play and /play/lobby -- UUID, game check (French no-game message), name + 12-avatar grid + « C'est parti » one-pass join, lobby with SSE roster (« En attente… »/« Prêt »), INV-1 preload (every photo with one retry + 12 avatars) then ready POST -- the player journey.
- [x] `src/web/styles.css` -- play styles (join card, avatar grid with ring, roster rows, badges) -- DESIGN.md.
- [x] `vite.config.ts` -- add `/api` dev proxy -- dev-only parity with prod.
- [x] `src/server/join.test.ts` + `src/web/identity.test.ts` -- the I/O matrix: direct /play landing (fake webDist), UUID persistence, one-pass join + rejoin upsert, waiting→ready via explicit report, preload payload excludes is_correct, SSE roster <1 s on join AND ready (real listen + fetch + abort, short timeouts), no-game French refusal, avatar set exactly 12 -- automated proof.

**Acceptance Criteria:**
- E02-REQ-01: WHEN the SPA route /play is opened, the app shall render the join screen with no room code input.
- E02-REQ-15: WHEN the rehearsal runs, the app shall seat 40 clients joined by the URL as ready with no player-visible lag (manual demo; the design — one SSE connection, prepared statements, synchronous broadcast — is what this build delivers).

## Implementation Notes

- 2026-12-07 — Route deviation, recorded: the full route's synchronous implementing subagent could not be launched (this harness exposes no subagent tool). Implemented directly in this session from the plan as sole source of truth; the step-03 diff review and the step-04 review pass ran as prescribed.
- Decision: 409 + `NO_OPEN_GAME` for the no-lobby-game refusal (join, quiz, me); the client shows the envelope's French message verbatim with a « Réessayer » button.
- Decision: join upsert resets `ready = 0` — a rejoining client re-preloads and re-reports (INV-1); verified by the rejoin test.
- Decision: `GET /api/players/me` returns 409 `NO_OPEN_GAME` when no lobby game exists (S3 consumes this).
- Decision: SSE stream sends `retry: 1000`, the current roster on every (re)connect, and a 25 s `:ping` comment; hub closes all raws on plugin `onClose`.
- Files touched: src/server/{db,join,app}.ts, src/server/join.test.ts, src/shared/types.ts, src/web/{api,identity,identity.test,PlayApp,App}.tsx? (tsx only for PlayApp/App), src/web/styles.css, vite.config.ts, public/avatars/a01..a12.svg.
- Surprise: React StrictMode double-invokes effects in dev — the first preload guard version silently suppressed the ready report; replaced with a plain cancelled-flag effect (prod unaffected, dev now correct).

## Plan Change Log

## Review Triage Log

### 2026-12-07 — Review pass
- verdicts: 3 findings — high 1, medium 1, low 1, false 0, maybe-false 0
- Note: the harness exposes no subagent tool (see Implementation Notes); the Quick lens ran in-session by inspection, following the lens prompt (plan + context + AGENTS.md + diff read; no code modification during review).
- findings:
  - `[high]` `[patch]` Dockerfile web-build stage never copies `public/`, so the CI image ships without /avatars/*.svg — join screen renders 12 broken images in production (avatars live in public/, Vite copies it only when present; Dockerfile lines 8–9). Fix applied: `COPY public/ ./public/` in the web-build stage.
  - `[medium]` `[patch]` INV-6 leak: network-level fetch failures surface the browser's English « Failed to fetch » on /play — api() maps only HTTP error bodies to French (src/web/api.ts). Fix applied: fetch wrapped in try/catch throwing the French « Impossible de joindre le serveur. Réessaie ! ».
  - `[low]` `[patch]` src/web/identity.ts: a throwing localStorage.setItem (private-mode quota quirks) inside the render memo bricks the app white-screen; fix applied: setItem wrapped in try/catch so the join still works with a session-scoped uuid.

## Design Notes

- SSE hub lives in the join module: `Set<(chunk: string) => void>` of hijacked raw replies; `broadcastRoster(db)` serializes one `event: roster\ndata: {...}\n\n` and writes it to all. Cleanup on `req.raw.on('close')` and plugin `onClose` ends all streams (clean SIGTERM).
- Roster payload is fixed by contract (`name, avatar_id, ready` only — no uuid): the lobby marks the player's own row by name+avatar match and flips its badge from its own ready call; cosmetic-only collision accepted for one evening.
- Join upsert resets `ready = 0`: a rejoining client reloads and must re-report ready (INV-1).
- One lobby game: `SELECT ... FROM game WHERE status = 'lobby' ORDER BY id DESC LIMIT 1` (INV-4).
- Tests seed via a second better-sqlite3 handle on the same temp SQLite file (WAL, same process) — no admin login dance; SSE tests use `app.listen({ port: 0 })` + `fetch` + `AbortController`, never `inject` (inject would wait for a stream that never ends).

## Verification

**Commands:**
- `npm test` -- expected: all suites green, including the new join + identity tests.
- `npm run build` -- expected: tsc clean, vite build emits dist/web with avatars/.

## Auto Run Result

Status: built

Summary of implemented change: E02-S1 « L'arrivée des joueurs » end to end — `game` + `participant` tables per the E02 contract; a `join` server module owning POST /api/join (upsert, ready reset), POST /api/players/me/ready, GET /api/players/me, GET /api/game/quiz (never carries is_correct) and GET /api/stream (the one SSE transport: hijacked raw reply, unbuffered-friendly headers, initial roster on connect, 25 s ping, hub cleanup); a `/play` React surface — UUIDv4 identity in localStorage, one-pass join (name + one avatar tap + « C'est parti »), INV-1 preload (every question photo with one retry + all 12 avatars, then the ready report, never a timer), SSE-fed roster with « En attente… »/« Prêt » badges, French no-game screen with « Réessayer »; 12 hand-authored cartoonish SVG avatars bundled at /avatars/a01..a12.svg; Dockerfile ships public/ into the image.

Files changed:
- `src/server/db.ts` — game + participant schema (E02 contract verbatim).
- `src/server/join.ts` — new: the whole E02 API + SSE hub.
- `src/server/app.ts` — registers joinRoutes outside the admin scope.
- `src/server/join.test.ts` — new: 9 tests covering the I/O matrix (SSE via real listen + fetch).
- `src/shared/types.ts` — AVATAR_COUNT, avatarUrl, PLAYER_UUID_RE, payload types.
- `src/web/PlayApp.tsx` — new: join screen + lobby (SSE roster, INV-1 preload → ready).
- `src/web/identity.ts` + `src/web/identity.test.ts` — new: localStorage UUIDv4 identity.
- `src/web/api.ts` — new: api helper extracted from App.tsx; French network-failure message.
- `src/web/App.tsx` — routes /play and /play/lobby to PlayApp; stub removed.
- `src/web/styles.css` — play surface styles (Success token added).
- `vite.config.ts` — /api dev proxy.
- `public/avatars/a01..a12.svg` — 12 hand-authored avatars.
- `Dockerfile` — COPY public/ into the web-build stage (review patch).
- Ticket + plan files updated (story Notes, plan).

Review findings breakdown: 3 findings (Quick lens, run in-session by inspection — no subagent tool in this harness): 1 high patched (Dockerfile missing public/ → image without avatars; fix verified by a local `docker build --target web-build` showing all 12 SVGs in dist/web/avatars), 1 medium patched (INV-6: English « Failed to fetch » could surface on /play → api() now throws a French message), 1 low patched (localStorage.setItem throw bricked the app → try/catch degrades to a session uuid). 0 deferred, 0 rejected.

Follow-up review recommendation: true — named unverified risk: the two client-side patches (French network-failure path, localStorage degradation) have no automated coverage; browser e2e is out of this story's scope.

Verification performed: `npm test` — 32/32 pass (21 E01 + 11 new, incl. SSE <1 s on join and ready via real sockets); `npm run build` — tsc clean, vite bundle emitted (avatars verified in dist/web/avatars); `docker build --target web-build` + `ls dist/web/avatars` in the image — 12 SVGs present.

Residual risks: the ready POST has no client retry on a transient failure (player stays « En attente… » — host can still start per the start rule); roster rows match "me" by name+avatar (contract payload carries no uuid) — cosmetic-only collisions; E02-REQ-15 rehearsal proof is a manual demo by design.
