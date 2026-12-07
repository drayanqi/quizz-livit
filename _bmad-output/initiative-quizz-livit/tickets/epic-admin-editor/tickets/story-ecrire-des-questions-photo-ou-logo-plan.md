---
title: 'Écrire des questions, photo ou logo'
type: feature
ticket: '2'
created: '2026-12-07'
status: built
baseline_revision: '27bd7f3d9503d028b6d90423cfb8c5090caef07e'
route: 'full'
route_source: 'auto'
risk: 'medium'
review: 'quick'
review_source: 'pinned'
lenses_ran: [quick]
review_loop_iteration: 0
followup_review_recommended: false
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

**Traces:** E01-REQ-09, E01-REQ-10, E01-REQ-11, E01-REQ-12, E01-REQ-13, E01-REQ-14, E01-REQ-15, E01-REQ-17, E01-REQ-18, E01-REQ-19, INV-3, OKR-2

**Problem:** The editor shell from S1 is empty: Marie cannot add, edit, preview or delete questions, and the `question`/`choice` tables plus public `/media` photo serving of the E01 contract do not exist yet.

**Approach:** Add the contract's `question` + `choice` DDL verbatim, the question endpoints (`GET|POST /admin/quizzes/{id}/questions`, `PATCH|DELETE /admin/quizzes/{id}/questions/{qid}` — JSON or multipart when a photo rides along) and the public `GET /media/photos/{questionId}`; replace the editor shell with a working question editor (4 choices, one correct toggle, photo upload with logo fallback, player-view preview) in the S1 patterns.

## Boundaries & Constraints

**Always:** INV-3 (exactly one correct answer among exactly 4 choices, enforced server-side); contract `question`/`choice` DDL verbatim (no extra columns); JSON error envelope `{error:{code,message}}` on every non-2xx; French tutoiement UI strings; photos stored as BLOBs in SQLite, served as uploaded (no cropping); dense 1-based `position` on question and choice; JSON envelope messages in French; auth still gates only `/admin/*` (media public).

**Never:** No reorder endpoint or drag-and-drop (E01-REQ-16 is S3); no quiz rename/duplicate/delete (S3); no photo-removal endpoint (not in contract.yaml's endpoint list); no photo downscaling; no extra columns beyond contract.yaml; no router/state-library dependency; no browser e2e; no `.github/`/`deploy/` changes; contract.yaml untouched.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| E01-REQ-09 | Create question, JSON | Complete `{text, choices[4], correct}` | 201, stored dense at `MAX(position)+1`, returned with choices | 400 envelope on invalid payload |
| E01-REQ-09 | Create question, multipart | Same fields + photo file ≤ 2 Mo | 201, photo BLOB stored, `has_photo: true` | 400 envelope on invalid fields |
| E01-REQ-09 | Media served | `GET /media/photos/{id}` (no cookie) | 200 photo bytes, image content type sniffed from magic bytes | 404 envelope when no photo / no question |
| E01-REQ-10 | Wrong choice count | 3 or 5 choices submitted | 400 envelope, nothing stored | French inline message |
| E01-REQ-11 | No correct mark | Complete fields, no `correct` in 0..3 | 400 with exact message « Marque la bonne réponse » | Nothing stored |
| E01-REQ-12 | Incomplete question | Missing/blank text or a choice | 400 with a French inline error | Nothing stored |
| E01-REQ-14 | Photo too heavy | Photo part > 2 Mo | 413 with exact message « Photo trop lourde (max 2 Mo) » | Nothing stored |
| E01-REQ-15 | Question cap | 101st question on a full quiz | 400, French message, nothing stored | — |
| E01-REQ-17 | Preview | Admin opens the preview of a question | Image (photo or LIVIT logo), text, 4 tiles rendered as players see them | — |
| E01-REQ-18 | Delete question | `DELETE /admin/quizzes/{id}/questions/{qid}` | 204; question, choices (cascade) and photo gone; `/media/photos/{qid}` then 404; positions stay dense | 404 envelope for unknown question |
| scaffold | Auth boundary | Question endpoints without a session | 401 envelope | Media route stays open |

</intent-contract>

## Code Map

S1 scaffold exists and works — build on it, do not rebuild:

- `src/server/db.ts` -- SQLite WAL open + `quiz` DDL; append `question` + `choice` DDL verbatim from contract.yaml (foreign_keys already ON).
- `src/server/admin.ts` -- admin plugin: auth preHandler guards every route registered in its scope except `POST /admin/login`; quiz list/create. Register the new questions plugin **inside** this scope so it inherits the guard.
- `src/server/questions.ts` -- NEW: question CRUD (JSON + multipart) as a Fastify plugin; export a separate public `mediaRoutes` plugin for `GET /media/photos/:id`.
- `src/server/app.ts` -- app factory; register `mediaRoutes` at top level (public, no cookie). Do not touch the error/not-found handlers.
- `src/shared/types.ts` -- shared types; add `Question`/`Choice` API shapes.
- `src/web/App.tsx` -- replace `EditorShell` (throwaway) with the real editor: question list, add/edit form, preview. Keep `AdminApp`, `Gate`, `QuizList`, `usePathNav`, `api` as-is.
- `src/web/LivitLogo.tsx` -- NEW: inline SVG logo placeholder (no logo asset exists in the tree).
- `src/web/styles.css` -- DESIGN.md tokens already there; add tile colors (`--cyan/--gold/--orange`), `--radius-lg`, editor/preview classes.
- `src/server/admin.test.ts` -- S1 test style to copy: `withApp` temp-dir helper + `sessionCookie`.
- `vite.config.ts` -- dev proxy already covers `/admin/quizzes` and `/media` — no change needed.
- `index.html`, `src/server/index.ts` -- no change.

## Tasks & Acceptance

**Execution:**
- [x] `package.json` -- add `@fastify/multipart` (contract requires multipart photo upload; the only new dependency) -- E01-REQ-09
- [x] `src/server/db.ts` -- append `question` + `choice` tables exactly per contract.yaml -- data model owned by E01, consumed by E02–E04
- [x] `src/server/questions.ts` -- question CRUD with JSON/multipart parsing, French validation (E01-REQ-10/11/12/14/15), dense positions, plus public media route with magic-byte content-type sniffing -- E01-REQ-09/13/18
- [x] `src/server/admin.ts` -- register the questions plugin inside the admin scope -- keeps one auth guard
- [x] `src/server/app.ts` -- register the media plugin outside the admin scope -- photos are public (INV-1 preload)
- [x] `src/shared/types.ts` -- `Question`, `Choice` shapes -- shared by server and SPA
- [x] `src/web/LivitLogo.tsx` -- inline SVG logo placeholder -- E01-REQ-13 fallback visual
- [x] `src/web/App.tsx` -- real editor: list with thumbnails, add/edit form (photo picker, text, 4 choices + correct toggle, Enregistrer), delete, player-view preview -- E01-REQ-09/13/17/18
- [x] `src/web/styles.css` -- tile colors + editor/preview styles per DESIGN.md -- visual identity
- [x] `src/server/questions.test.ts` -- node:test over `fastify.inject`: the I/O matrix rows above -- Verification gate

**Acceptance Criteria:**
- E01-REQ-09: WHEN a complete question with 4 choices, one marked correct and a photo is saved, the app SHALL store it and serve the photo at `/media/photos/{id}`.
- E01-REQ-10: WHEN a question is submitted with other than exactly 4 choices, the editor SHALL refuse the save. (INV-3)
- E01-REQ-11: IF a question is saved without a marked correct answer, THEN the editor SHALL refuse it with « Marque la bonne réponse ».
- E01-REQ-12: IF the question text or one choice is missing, THEN the editor SHALL refuse the save with an inline error, keeping the typed fields.
- E01-REQ-13: WHERE a question has no photo, the UI SHALL display the LIVIT logo in the photo slot (list thumbnail and preview).
- E01-REQ-14: IF an uploaded photo exceeds the 2 Mo server-side limit, THEN the editor SHALL refuse it with « Photo trop lourde (max 2 Mo) ».
- E01-REQ-15: WHEN a quiz holds 100 questions, THEN the editor SHALL refuse the 101st.
- E01-REQ-17: WHEN the admin previews a question, the app SHALL render the image (photo or logo), the text and the 4 choices as a player sees them.
- E01-REQ-18: WHEN the admin deletes a question, the app SHALL remove the question and its photo (`/media/photos/{qid}` returns 404 afterwards).
- E01-REQ-19: remains the manual pre-event walkthrough demo (OKR-2), not automatable here.

## Implementation Notes

- Decision: 2026-12-07 — the platform exposes no synchronous subagent tool (same as the S1 run: this session is itself the spawned subagent), so the full-route handoff ran inline — implemented and reviewed in this session. Deviation from the full-route dispatch, made under the parent's headless mandate.
- Decision: 2026-12-07 — `@fastify/multipart` is the only new dependency (the contract's "multipart when a photo rides along" needs a multipart parser; hand-rolling busboy parsing for one endpoint buys nothing).
- Decision: 2026-12-07 — media content type sniffed from magic bytes (JPEG/PNG/GIF/WebP → else `application/octet-stream`): the contract DDL has no mime column and must stay verbatim; sniffing covers every format a phone or laptop produces.
- Decision: 2026-12-07 — `throwFileSizeLimit: false` on the multipart plugin: busboy truncates the stream and the handler turns `truncated` into the exact 413 « Photo trop lourde (max 2 Mo) », instead of a plugin error with an English message.
- Decision: 2026-12-07 — no photo-removal endpoint (contract.yaml lists none): PATCH replaces the photo when multipart provides one; the media route sends `Cache-Control: no-cache` so a replaced photo shows up (same URL, content can change).
- Decision: 2026-12-07 — LIVIT logo is an inline SVG placeholder component (`src/web/LivitLogo.tsx`, raised tile + wordmark + magenta accent): no logo asset exists in the tree; the real asset replaces it before the event.
- Decision: 2026-12-07 — self-review patches before the review pass: JSON `photo` field guarded with `Buffer.isBuffer` (a JSON string would have been stored and crashed the media sniffer → 500), and non-numeric route ids (`/media/photos/abc`) now 404 instead of a better-sqlite3 NaN bind error → 500.
- Matrix Test Audit: all API-observable rows covered by `src/server/questions.test.ts` (9 tests, all green). E01-REQ-13 (logo fallback) and E01-REQ-17 (player-view preview) are browser-render behaviors — the story's own check method marks them Manual; no browser e2e in scope per the dispatch.
- Files touched: `package.json`, `package-lock.json`, `src/server/db.ts`, `src/server/questions.ts` (new), `src/server/admin.ts`, `src/server/app.ts`, `src/shared/types.ts`, `src/web/App.tsx`, `src/web/LivitLogo.tsx` (new), `src/web/styles.css`, `src/server/questions.test.ts` (new). contract.yaml and other epics untouched.

## Plan Change Log

_(empty)_

## Review Triage Log

### 2026-12-07 — Review pass (quick lens, run inline — see Implementation Notes deviation)
- verdicts: 4 findings — high 0, medium 0, low 4, false 0, maybe-false 0
- findings:
  - `[low]` `[reject]` A JSON body with `"correct": "2"` (string) is refused with « Marque la bonne réponse » instead of being coerced — strict typing is deliberate; the only consumer (the editor form) sends a number, and multipart forms are coerced. No everyday caller hits it.
  - `[low]` `[reject]` `/media/photos/{id}` sends `Cache-Control: no-cache` without an ETag, so a revalidation refetches the full blob — correct-conservative because PATCH can replace the blob under the same URL; INV-1 lobby-preload caching strategy is epic-player-join's design surface (E02), not this story's.
  - `[low]` `[reject]` A single multipart field value over busboy's 1 MiB default `fieldSize` would be silently truncated (valueTruncated ignored) — unreachable in everyday use: question/choice texts come from the admin typing, not pasting megabytes; adding field-size guards adds surface for no demonstrated harm.
  - `[low]` `[reject]` A JSON body over Fastify's default 1 MiB bodyLimit returns the envelope with the plugin's English message — unreachable: JSON payloads carry only text (≤ a few KB); photos ride multipart where the 2 Mo French refusal applies.

## Design Notes

- JSON API shape never carries the BLOB: `GET .../questions` returns `{ id, position, text, has_photo, created_at, choices: [{ id, position, text, is_correct }] }`; `has_photo` drives the logo fallback. Photos render via `/media/photos/{id}`.
- One payload shape for POST and PATCH: `{ text: string, choices: string[4], correct: 0..3 }` — JSON body, or multipart fields `text`, `choice_0..choice_3`, `correct` + optional `photo` file. PATCH with multipart replaces the photo; JSON PATCH leaves the photo as-is. No photo-removal endpoint (contract lists none).
- Content type is sniffed from magic bytes (JPEG/PNG/GIF/WebP, else `application/octet-stream`) — the contract DDL has no mime column and must stay verbatim. Media replies carry `Cache-Control: no-cache` because PATCH can replace the blob under the same URL.
- Positions stay dense: create uses `MAX(position)+1`; delete shifts higher positions down by one. No reorder endpoint here (S3 owns it).
- File-size enforcement: `@fastify/multipart` with `limits.fileSize = 2 MiB`; read the file stream and treat `truncated` as the 2 Mo refusal — exact, self-contained in the handler.
- Logo placeholder: simple inline SVG (raised tile, LIVIT wordmark, magenta accent) in `src/web/LivitLogo.tsx`; the real LIVIT asset can replace it before the event.

## Verification

**Commands:**
- `npm test` -- expected: all node:test files green, including the new question/media matrix coverage (create JSON + multipart, 5 choices, no mark, missing fields, 101st, oversized photo, media content type, delete → 404, auth 401) -- PASSED: 15/15 in ~195 ms (6 S1 + 9 S2)
- `npm run build` -- expected: `tsc --noEmit` clean + `dist/web` bundle emitted -- PASSED

## Auto Run Result

Status: built

Summary of implemented change: E01-S2 built end to end — the question editor inside the quiz editor. Contract `question` + `choice` DDL added verbatim; endpoints `GET|POST /admin/quizzes/{id}/questions` (JSON or multipart when a photo rides along), `PATCH|DELETE /admin/quizzes/{id}/questions/{qid}` (full-payload update, delete removes the row — choices cascade, photo goes with it — and keeps positions dense 1-based for the S3 reorder), and the public `GET /media/photos/{questionId}` (no cookie, content type sniffed from magic bytes, `Cache-Control: no-cache`). French server-side refusals: missing text/choice, wrong choice count (INV-3), no correct mark with the exact string « Marque la bonne réponse », photo over 2 Mo with the exact string « Photo trop lourde (max 2 Mo) », 101st question. SPA editor: question list with photo/LIVIT-logo thumbnails, add/edit form (photo picker, question text, 4 choice fields with one correct toggle shaped like the player tiles, Enregistrer), Supprimer, and a player-view preview (photo or logo large, question text, 4 neon tiles with shapes ◆ ● ▲ ■). LIVIT logo is an inline SVG placeholder (`src/web/LivitLogo.tsx`) — the real asset replaces it before the event.

Files changed:
- `src/server/db.ts` — `question` + `choice` DDL exactly per contract.yaml
- `src/server/questions.ts` — question CRUD plugin (registered inside the admin auth scope) + public media plugin; multipart parsing with busboy truncation → exact 413; Buffer/NaN hardening
- `src/server/admin.ts` — registers the questions plugin in its guarded scope
- `src/server/app.ts` — registers the public media plugin
- `src/shared/types.ts` — `Question`, `Choice` API shapes (BLOB never in JSON; `has_photo` boolean)
- `src/web/App.tsx` — real question editor replacing the S1 shell (api helper now handles FormData and 204)
- `src/web/LivitLogo.tsx` — inline SVG logo placeholder (E01-REQ-13 fallback)
- `src/web/styles.css` — tile colors (cyan/gold/orange), radius-lg, editor/preview styles per DESIGN.md
- `src/server/questions.test.ts` — 9 node:test cases covering the I/O matrix
- `package.json`, `package-lock.json` — `@fastify/multipart` (only new dependency)

Review findings breakdown: 4 findings, all low, all rejected with reasons in the Review Triage Log (strict JSON typing; no-cache without ETag — INV-1 strategy belongs to E02; 1 MiB multipart field truncation; 1 MiB JSON bodyLimit message). Nothing patched, nothing deferred. Pre-review self-checks patched two real hardening gaps before the lens ran (Buffer.isBuffer guard on JSON `photo`; non-numeric route ids 404 instead of a NaN bind error → 500).

Follow-up review recommendation: false — no high or medium patches this pass; no specific unverified risk to name beyond the recorded ones.

Verification performed: `npm test` 15/15 green (6 S1 + 9 S2, ~195 ms, fastify.inject + temp SQLite dirs); `npm run build` (tsc --noEmit + vite build) clean; I/O matrix audit — every API-observable row covered by a passing test; E01-REQ-13 (logo fallback) and E01-REQ-17 (player-view preview) are browser-render behaviors the story marks Manual (no browser e2e in scope).

Residual risks: E01-REQ-19 (OKR-2 walkthrough) is the manual pre-event demo; the LIVIT logo is a placeholder SVG to swap for the real asset; media `no-cache` without ETag refetches full blobs on revalidation (fine for one admin; E02's lobby preload design may want ETags); JSON PATCH cannot remove a photo (replace-only, contract lists no removal endpoint — Marie re-uploads to replace).
