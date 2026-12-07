---
title: 'La porte et le premier quiz'
type: feature
ticket: '1'
created: '2026-12-07'
status: built
baseline_revision: '947b3e4a44895748f26adc18d456b09b62e33b56'
route: 'full'
route_source: 'auto'
risk: 'medium'
review: 'quick'
review_source: 'pinned'
lenses_ran: [quick]
review_loop_iteration: 0
followup_review_recommended: true
context:
  - _bmad-output/initiative-quizz-livit/ux-system-quizz-livit/EXPERIENCE.md
  - _bmad-output/initiative-quizz-livit/ux-system-quizz-livit/DESIGN.md
  - _bmad-output/initiative-quizz-livit/arch-spine-quizz-livit/arch-spine-quizz-livit.md
  - _bmad-output/initiative-quizz-livit/tickets/epic-admin-editor/contract.yaml
warnings: []
deferred: []
---

<intent-contract>

## Intent

**Traces:** E01-REQ-01, E01-REQ-02, E01-REQ-03, E01-REQ-04, E01-REQ-19, E01-REQ-20, OKR-2

**Problem:** Nothing exists yet: E01-S1 must deliver the app scaffold (one TypeScript package, Fastify serving the API + built SPA from one process, SQLite WAL via better-sqlite3), the shared-password admin gate with throttling, and quiz creation — the foundation every later epic and the main-branch deploy pipeline builds on.

**Approach:** Scaffold per the spine (`src/server`, `src/web`, `src/shared`, better-sqlite3, no ORM, JSON error envelope). Implement the contract's `quiz` table plus only the S1 endpoints (`POST /admin/login`, `GET|POST /admin/quizzes`) exactly as written, an in-memory session + per-IP fixed-window throttle, `GET /health`, root multi-stage `Dockerfile`, `DATA_DIR`/`PORT` env. French admin UI: gate → quiz list → create → empty editor shell.

## Boundaries & Constraints

**Always:** JSON envelope `{ "error": { "code", "message" } }` on every non-2xx API response; password gates only `/admin/*` (media + future player routes open); `quiz` table columns exactly per contract.yaml; SQLite WAL, prepared SQL, no ORM; ISO-8601 UTC timestamps; French UI; `GET /health` → 200 "OK"; `DATA_DIR` auto-created (default `./data`); `PORT` default 3000; one process serves SPA + API; `.nvmrc` = `26`; dev keeps working on Node 24+.

**Never:** No `.github/` or `deploy/` changes; no contract.yaml edits; no question/choice tables or endpoints (S2/S3 own them — `POST /admin/quizzes/{id}/questions`, `PATCH|DELETE /admin/quizzes/{id}`, `duplicate`, `reorder`, `/media/photos/*` are later stories); no accounts/recovery; no ORM; no external session store; no new heavy test framework (node:test only); no Bungee font download in the admin.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| E01-REQ-01 | Correct password | `POST /admin/login` `{password}` = env `ADMIN_PASSWORD` | 200 + HttpOnly SameSite session cookie; subsequent `/admin/*` calls pass | No error expected |
| E01-REQ-02 | Wrong password | `POST /admin/login` wrong password | 401 envelope `{error:{code,message}}`, no cookie, no session | Gate shows inline error, stays on gate |
| E01-REQ-20 | Throttle | 11th `POST /admin/login` within one minute | 429 envelope, refused until the window resets | French error message |
| E01-REQ-04 | Quiz list | `GET /admin/quizzes` with valid session | 200 JSON array, every quiz by name | 401 envelope without session |
| E01-REQ-03 | Create quiz | `POST /admin/quizzes` `{name}` valid | 201, row persisted (id, name, ISO-8601 UTC stamps) | 400 envelope on missing/blank name |
| scaffold | Health | `GET /health` | 200 "OK", no cookie | No error expected |
| E01-REQ-19 | Walkthrough | Manual: admin creates quiz unassisted | Manual demo (Hugo) — not automated | — |

</intent-contract>

## Code Map

Greenfield — nothing to reuse; the tree holds only `_bmad-output/` planning docs and `AGENTS.md`.

- `package.json` -- npm, `"type": "module"`; deps: fastify@5, @fastify/cookie, @fastify/static, better-sqlite3; dev: typescript, vite, @vitejs/plugin-react, react@19, react-dom, @types/node
- `tsconfig.json` -- one config, `noEmit` + `allowImportingTsExtensions` (server runs on Node native type stripping; imports carry `.ts` extensions)
- `vite.config.ts` -- build `dist/web`; dev proxy for API prefixes only (`/admin/login`, `/admin/quizzes`, `/media`, `/health`) so `/admin` stays an SPA route in dev
- `index.html` -- Vite entry at repo root
- `Dockerfile`, `.dockerignore` -- stage 1 builds the Vite app, stage 2 slim node runtime: prod deps + `src/server` + built SPA, one process
- `.nvmrc` -- `26`
- `src/server/index.ts` -- env (`PORT` 3000, `DATA_DIR` ./data, `ADMIN_PASSWORD`), static SPA when built, SPA fallback, `/health`, JSON 404/500 envelope
- `src/server/db.ts` -- open SQLite at `${DATA_DIR}/quizz.db`, WAL, `quiz` DDL exactly per contract
- `src/server/admin.ts` -- login + session Map + per-IP 10/min fixed window; `GET|POST /admin/quizzes`; auth prehandler on `/admin/*` except login
- `src/server/app.ts` -- `buildApp({ dataDir, adminPassword })` factory so tests inject a temp dir
- `src/shared/types.ts` -- `Quiz`, error-envelope types
- `src/web/main.tsx`, `src/web/App.tsx` -- tiny path router: `/play`, `/host` placeholder stubs; `/admin`, `/admin/quizzes`, `/admin/quiz/:id`
- `src/web/admin/` -- Gate (inline error), QuizList (list + create form), EditorShell (name + « Ajoute ta première question »)
- `src/web/styles.css` -- DESIGN.md tokens (Surface Base/Raised, Ink, Magenta pill, rounded)
- `src/server/admin.test.ts` -- node:test + `fastify.inject`, temp SQLite dir

## Tasks & Acceptance

**Execution:**
- [x] `package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`, `.nvmrc`, `.dockerignore` -- scaffold the one-package build -- spine AD-2
- [x] `src/shared/types.ts` -- shared Quiz + envelope types -- cross-surface contract
- [x] `src/server/db.ts` -- SQLite WAL open + `quiz` DDL -- contract schema, AD-4
- [x] `src/server/admin.ts` + `src/server/app.ts` + `src/server/index.ts` -- login/throttle/session, quiz endpoints, static+fallback, `/health`, env -- E01-REQ-01..04, 20
- [x] `src/web/*` -- French admin UI (gate, list, editor shell) + placeholders -- E01-REQ-01..04, DESIGN/EXPERIENCE
- [x] `src/server/admin.test.ts` -- gate accept/reject, 11th attempt, create, list, unauthorized -- I/O matrix
- [x] `Dockerfile` -- multi-stage, one process, PORT/DATA_DIR -- deploy pipeline dependency

**Acceptance Criteria:**
- E01-REQ-01: WHEN the correct shared password is submitted on /admin, the app SHALL show the quiz list.
- E01-REQ-02: IF a wrong password is submitted, THEN the app SHALL show an inline error on the gate and stay on the gate.
- E01-REQ-03: WHEN the admin submits « Quiz de la soirée », the app SHALL create the quiz and open its empty editor (« Ajoute ta première question »).
- E01-REQ-04: WHEN the admin opens the quiz list, the app SHALL show every quiz by name.
- E01-REQ-20: IF an 11th login attempt arrives within one minute, THEN the app SHALL refuse it until the window resets.
- E01-REQ-19: remains the manual walkthrough demo (OKR-2), not automatable here.
- Scaffold: `npm test` passes, `npm run build` succeeds, `GET /health` returns 200 "OK".

## Implementation Notes

- Decision: 2026-12-07 — the platform exposes no synchronous subagent tool (only forbidden background automations), so this build session — itself the spawned subagent — implemented and reviewed inline instead of launching a fresh implementation child. Deviation from the full-route handoff, made under the parent's headless mandate.
- Decision: 2026-12-07 — `trustProxy: true` on Fastify (review patch): the login throttle keys on `req.ip`, which behind the nginx edge would otherwise be one shared proxy IP — a global 10/min lock. Assumes the existing nginx sends `X-Forwarded-For` (standard `proxy_set_header` pattern); if it does not, the throttle degrades to the global bucket, no worse than pre-patch.
- Decision: 2026-12-07 — server runs from TypeScript via Node's native type stripping (stable on Node 24+/26); `npm run build` type-checks with `tsc --noEmit` and bundles only the SPA. Local machine runs Node v26.13.1 (the dispatch said v24; reality is newer — dev unaffected either way, `.nvmrc` = 26).
- Decision: 2026-12-07 — Docker stages run `npm ci --ignore-scripts`: better-sqlite3 13.x ships per-platform prebuilds in-package (binding.gyp present but no install script → npm's implicit node-gyp rebuild needs python/make/g++ the slim image lacks). Verified: image builds and serves from one process; `USER node` + pre-owned `/data` matches the compose named volume.
- Decision: 2026-12-07 — sessions and throttle windows are in-memory (one process, one evening, AD-4): a restart costs the admin one re-login. Session cookie has no `secure` flag so LAN/plain-HTTP testing keeps working; edge TLS unaffected.
- Decision: 2026-12-07 — react/react-dom moved to devDependencies: the server never imports them at runtime (bundled into `dist/web`), keeping `npm ci --omit=dev` slim.
- Files touched: everything under `src/`, root config files, `Dockerfile`; no `.github/` or `deploy/` change; contract.yaml untouched. `npm audit` clean (fixed by upgrading @fastify/static 8→11: path-traversal advisories).

## Plan Change Log

_(empty)_

## Review Triage Log

### 2026-12-07 — Review pass (quick lens, run inline — see Implementation Notes deviation)
- verdicts: 5 findings — high 1, medium 0, low 3, false 1, maybe-false 0
- findings:
  - `[high]` `[patch]` Login throttle keys on `req.ip`, which behind the VPS nginx edge is one shared proxy IP — the 10/min limit becomes a global lock that can shut Marie out right before the event (E01-REQ-20's failure mode) — verified: compose maps `127.0.0.1:3210` and nginx reverse-proxies; Fastify `req.ip` is the socket IP without `trustProxy`. Fix applied: `trustProxy: true` in `src/server/app.ts` (client IP from nginx `X-Forwarded-For`; app only reachable via the proxy). Tests + build re-run green; image rebuilt and re-probed.
  - `[low]` `[reject]` Editor CTA is a disabled button whose only hint is a `title` tooltip (unfocusable) — cosmetic in a throwaway shell replaced wholesale by S2; the accessibility floor is basic legibility, no formal WCAG target.
  - `[false]` `[reject]` Claimed `GET /admin/login` returns a JSON envelope instead of the SPA gate — refuted: the auth preHandler only scopes routes registered inside the admin plugin; unregistered paths reach the notFoundHandler, which serves the SPA for text/html navigations (proven by the smoke test on `/admin/quiz/12`).
  - `[low]` `[reject]` Password comparison is not timing-safe — throttle caps sampling at 10/min, the password is random high-entropy and lives one evening; a timing attack is infeasible and the contract does not require it.
  - `[low]` `[reject]` `refresh()` conflates network errors with 401 and shows the gate — the next login attempt recovers the session flow; nothing is lost; full error-typing is plumbing without everyday impact.

## Design Notes

- Sessions: in-memory `Map<token>` + cookie `sid` (HttpOnly, SameSite=Lax, Path=/, no Max-Age). One process, one evening (AD-4); a restart costs one re-login — accepted.
- Throttle: per-IP fixed window `Map<ip, {count, start}>`, 60 000 ms; every login attempt counts (right or wrong); 429 + envelope on refusal.
- Admin auth shape: `buildApp` prehandler guards `/admin/*` except `POST /admin/login`; 401 envelope `UNAUTHORIZED`.
- Editor shell needs no new endpoint: it derives the quiz from `GET /admin/quizzes` by id.
- Server runs from TS via Node native type stripping (stable Node 24+/26) — no server compile step; `npm run build` = `tsc --noEmit && vite build` (type check + SPA bundle).
- UI: no client state library, no router dependency — a ~15-line pathname switch; auth state = whatever `GET /admin/quizzes` answers (401 → gate).

## Verification

**Commands:**
- `npm test` -- expected: all node:test files green (gate accept/reject, 429 on 11th, create, list, 401 without session) -- PASSED: 6/6 in ~230 ms
- `npm run build` -- expected: tsc clean + `dist/web` bundle emitted -- PASSED
- `docker build -t quizz-livit .` -- expected: image builds; `docker run` serves `/health` = 200 "OK" -- PASSED (remote dockerdev-557 context; cross-container probe: health 200 "OK", login sets HttpOnly SameSite=Lax cookie, wrong password 401 envelope, sessioned list 200, unauthenticated 401 envelope, `/data/quizz.db` created)

## Auto Run Result

Status: built

Summary of implemented change: E01-S1 built end to end — the app scaffold per the spine (one TypeScript package: Fastify 5 server serving the API and the built React 19 + Vite 8 SPA from one process, better-sqlite3 in WAL mode with prepared SQL, no ORM), the contract's `quiz` table, the S1 admin endpoints (`POST /admin/login` with HttpOnly SameSite session cookie + per-IP 10/min throttle, `GET|POST /admin/quizzes`) with the JSON error envelope on every non-2xx, `GET /health`, a root multi-stage Dockerfile (PORT/DATA_DIR env), and the French admin UI: password gate with inline error, quiz list, create quiz, empty editor shell.

Files changed:
- `package.json`, `package-lock.json`, `tsconfig.json`, `vite.config.ts`, `index.html`, `.nvmrc` (26), `.dockerignore` — one-package scaffold and tooling
- `src/server/index.ts` — entrypoint: PORT (3000), DATA_DIR (./data), ADMIN_PASSWORD required
- `src/server/app.ts` — app factory: cookies, admin plugin, static SPA + fallback, /health, JSON envelope, trustProxy
- `src/server/admin.ts` — login/throttle/session, quiz list + create (contract paths)
- `src/server/db.ts` — SQLite WAL open + `quiz` DDL exactly per contract.yaml
- `src/shared/types.ts` — Quiz + ErrorEnvelope shared by both sides
- `src/web/main.tsx`, `src/web/App.tsx`, `src/web/styles.css`, `src/web/vite-env.d.ts` — SPA, minimal router, gate/list/editor shell, DESIGN.md tokens
- `src/server/admin.test.ts` — 6 node:test cases over fastify.inject with temp SQLite dirs
- `Dockerfile` — multi-stage: Vite build → slim node:26-slim runtime, one process, node-owned /data

Review findings breakdown: 5 findings — 1 high patched (trustProxy: per-IP throttle would have collapsed into a global lock behind the nginx edge; fixed, re-verified), 1 false (refuted: unregistered admin paths fall through to the SPA fallback), 3 low rejected with reasons in the Review Triage Log. Nothing deferred.

Follow-up review recommendation: true — patched entry was high. Specific unverified risk: whether the existing la-chatte nginx edge sends `X-Forwarded-For` (standard pattern assumed); if it does not, the throttle degrades to a global 10/min bucket (no worse than pre-patch, but worth one look at the nginx config before the event).

Verification performed: `npm test` 6/6 green; `npm run build` (tsc --noEmit + vite build) clean; `npm audit` 0 vulnerabilities; Docker image built on the remote context and probed cross-container: /health 200 "OK", login sets HttpOnly SameSite=Lax cookie, wrong password 401 envelope, sessioned list 200, unauthenticated 401 envelope, `/data/quizz.db` created on the volume path; local server smoke: SPA served at `/`, `/admin`, `/admin/quiz/12` (text/html), API 404s enveloped.

Residual risks: sessions/throttle are in-memory (restart = one re-login, accepted for one evening); trustProxy assumes nginx sets X-Forwarded-For (see follow-up recommendation); E01-REQ-19 (OKR-2) is the manual walkthrough demo, not automatable here.
