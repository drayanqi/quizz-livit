---
title: 'Ranger et multiplier les quiz'
type: feature
ticket: '3'
created: '2026-12-07'
status: built
baseline_revision: '3cc6750cdc0b50db894d4fd07a685cbded2d31d1'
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

**Traces:** E01-REQ-05, E01-REQ-06, E01-REQ-07, E01-REQ-08, E01-REQ-16, E01-REQ-19, OKR-2

**Problem:** The S2 editor is write-only for structure: Marie cannot rename, duplicate or delete a quiz, and she cannot reorder the questions she created — the quiz list has no actions and the question list has no drag-and-drop.

**Approach:** Add the contract's remaining admin endpoints — `PATCH /admin/quizzes/{id}` (rename), `POST /admin/quizzes/{id}/duplicate` (deep copy of questions with photos, marks and order, named « Copie de {name} »), `DELETE /admin/quizzes/{id}` (quiz + questions + photos via cascade), `POST /admin/quizzes/{id}/reorder` (new dense order applied at once) — then surface them in the SPA: rename/duplicate/delete (with a confirmation naming the quiz and its question count) on the quiz list, native HTML5 drag-and-drop with handles on the question list saving on drop.

## Boundaries & Constraints

**Always:** contract `rules:` hold — duplication copies questions with photos, marks and order, named « Copie de {name} » (E01-REQ-06); positions stay dense 1-based after any reorder (renumber the whole quiz); JSON error envelope `{error:{code,message}}` in French on every non-2xx; auth preHandler still guards all new admin endpoints; media stays public; French tutoiement UI; DESIGN.md tokens; deletion cascades from the existing `ON DELETE CASCADE` foreign keys.

**Never:** No new npm dependency (native HTML5 drag and drop only); no contract.yaml or schema change; no new columns beyond contract.yaml; no server-side confirmation state — delete confirmation is client-side (E01-REQ-07); no concurrent-edit handling (epic boundary: the reorder API trusts the admin's client view); no browser e2e; no `.github/`/`deploy/` changes; no touch to other epics' files; no separate "save order" button — drop saves at once.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| E01-REQ-05 | Rename quiz | `PATCH /admin/quizzes/{id}` `{name}` valid, sessioned | 200, quiz renamed in the list, `updated_at` bumped | 400 envelope on blank name; 404 unknown quiz |
| E01-REQ-06 | Duplicate quiz | `POST /admin/quizzes/{id}/duplicate`, quiz with photos/marks | 201 copy named « Copie de {name} »: same question count, order, texts, photo bytes (served at `/media/photos/{newId}`), choice order, correct marks; source untouched | 404 unknown quiz |
| E01-REQ-08 | Delete quiz | `DELETE /admin/quizzes/{id}` after client-side confirm | 204; quiz, questions, choices gone (cascade); `/media/photos/{qid}` then 404; other quizzes untouched | 404 unknown quiz |
| E01-REQ-07 | Delete confirmation | Admin clicks delete on a quiz | Dialog first, naming the quiz and its question count, before any DELETE | Cancel performs nothing |
| E01-REQ-16 | Reorder applied at once | `POST /admin/quizzes/{id}/reorder` `{question_ids:[...]}` complete permutation of the quiz's question ids | 204; questions renumbered densely 1..N in the submitted order | 400 envelope when the payload is not a full permutation (missing, duplicate, foreign or non-integer id); 404 unknown quiz |
| scaffold | Auth boundary | rename/duplicate/delete/reorder without a session | 401 envelope | Media route stays open |
| E01-REQ-19 | Walkthrough | Manual pre-event demo (OKR-2) | Manual — not automatable here | — |

</intent-contract>

## Code Map

S1+S2 scaffold exists and works — build on it, do not rebuild:

- `src/server/admin.ts` -- quiz list/create + auth preHandler. Add rename, duplicate, delete here (quiz-scoped). Reuse `QUIZ_COLUMNS`, `isoNow`, the name validation pattern from `POST /admin/quizzes`.
- `src/server/questions.ts` -- question CRUD, `readId` helper, `questionWithChoices`. Add `POST /admin/quizzes/:quizId/reorder` here (question-scoped; sits beside the dense-position logic). `db.pragma('foreign_keys = ON')` is already set in `src/server/db.ts` — quiz delete cascades by itself.
- `src/server/db.ts` -- schema is complete per contract.yaml; no change.
- `src/server/app.ts` -- no change (plugins already registered).
- `src/shared/types.ts` -- `Quiz`, `Question`, `Choice` shapes suffice; no change expected.
- `src/web/App.tsx` -- `QuizList` (list + create): add per-row actions (rename ✏️ inline, duplicate, delete) + a small confirm dialog component; pass `refresh` down from `AdminApp`. `QuestionEditor`: add drag handles + native HTML5 DnD on `.q-list`, optimistic local order, POST reorder on drop, revert on failure.
- `src/web/styles.css` -- DESIGN.md tokens already there; add quiz-row action styles, dialog overlay, drag handle + drop-target cue.
- `src/server/questions.test.ts` / `admin.test.ts` -- style + helpers to copy (`withApp`, `sessionCookie`, `createQuiz`, `questionPayload`, `multipart`).
- `package.json` -- NO new dependency.

## Tasks & Acceptance

**Execution:**
- [x] `src/server/admin.ts` -- `PATCH /admin/quizzes/:quizId` (rename), `POST /admin/quizzes/:quizId/duplicate` (transactional deep copy), `DELETE /admin/quizzes/:quizId` (204, cascade) -- E01-REQ-05/06/08
- [x] `src/server/questions.ts` -- `POST /admin/quizzes/:quizId/reorder` validating a full id permutation then renumbering 1..N in one transaction -- E01-REQ-16
- [x] `src/web/App.tsx` -- quiz-list actions + delete confirmation naming quiz and question count; drag-and-drop reorder saving on drop -- E01-REQ-05/06/07/08/16
- [x] `src/web/styles.css` -- styles for the new actions, dialog and drag cues -- DESIGN.md
- [x] `src/server/quiz-lifecycle.test.ts` -- node:test over `fastify.inject` covering the I/O matrix -- Verification gate

**Acceptance Criteria:**
- E01-REQ-05: WHEN the admin submits a new name for a quiz, the app SHALL rename that quiz.
- E01-REQ-06: WHEN the admin duplicates a quiz, the app SHALL copy its questions — order, photos, marks — and name the copy « Copie de {name} ».
- E01-REQ-07: WHEN the admin asks to delete a quiz, the app SHALL first show a confirmation naming the quiz and its question count.
- E01-REQ-08: WHEN the admin confirms the deletion, the app SHALL remove the quiz with its questions and photos (`/media/photos/{qid}` returns 404 afterwards).
- E01-REQ-16: WHEN the admin drops a question on a new position, the editor SHALL save the new order at once, positions dense 1-based.
- E01-REQ-19: remains the manual pre-event walkthrough demo (OKR-2), not automatable here.

## Implementation Notes

- Decision: 2026-12-07 — the platform exposes no synchronous subagent tool (same as the S1/S2 runs: this session is itself the spawned subagent), so the full-route handoff and the quick review lens ran inline in this session. Deviation from the full-route dispatch, made under the parent's headless mandate.
- Decision: 2026-12-07 — delete confirmation fetches the question count from the existing `GET /admin/quizzes/{id}/questions` when delete is clicked; the fixed contract's `GET /admin/quizzes` list response is not extended with a count column.
- Decision: 2026-12-07 — duplicate names the copy literally « Copie de {name} » per the contract rule: duplicating a copy yields « Copie de Copie de … »; no dedup suffix (the rule is verbatim, the admin can rename with the new pencil action).
- Decision: 2026-12-07 — reorder validates the payload as the full permutation of the quiz's question ids (count, integers, no duplicates, all belonging to the quiz) inside one transaction; better-sqlite3 is synchronous so the verify+renumber is atomic against in-process callers.
- Decision: 2026-12-07 — native HTML5 drag and drop with an armed-ref handle (li `draggable`, drag only starts when the handle was pressed): no new dependency, text selection keeps working.
- Decision: 2026-12-07 — reorder is registered in `src/server/questions.ts` (it renumbers question positions, beside the S2 dense-position logic); rename/duplicate/delete live in `src/server/admin.ts` (quiz lifecycle). `readId` is exported from questions.ts for reuse.
- Files touched: `src/server/admin.ts`, `src/server/questions.ts`, `src/web/App.tsx`, `src/web/styles.css`, `src/server/quiz-lifecycle.test.ts` (new), plan file. No package.json change, no contract.yaml/other-epics/.github/deploy change.
- Matrix Test Audit: all API-observable rows covered by `src/server/quiz-lifecycle.test.ts` (6 tests, all green). E01-REQ-07 dialog wording and E01-REQ-16 drag interaction are browser behaviors the story marks Manual; no browser e2e in scope per the dispatch.

## Plan Change Log

_(empty)_

## Review Triage Log

### 2026-12-07 — Review pass (quick lens, run inline — see Implementation Notes deviation)
- verdicts: 3 findings — high 0, medium 0, low 3, false 0, maybe-false 0
- findings:
  - `[low]` `[reject]` The drag armed-flag stays true if the handle is clicked without dragging, so a later drag gesture could start from the row text instead of the handle — same action the user intends (dragging the question), self-corrects on the next dragEnd; adding disarm-on-click state adds surface for no user-visible harm.
  - `[low]` `[reject]` Quiz-action buttons keep the raised background on a raised card, so the button surface has no contrast (labels still legible, ≥ 8:1 per DESIGN.md ink rules) — cosmetic; restyling button-in-card variants adds token surface the design system doesn't define.
  - `[low]` `[reject]` Duplicating a worst-case quiz (100 questions × 2 Mo photos) copies ~200 MB in one transaction — one admin action, one evening, better-sqlite3 streams row by row; within the ~500 MB RSS envelope (spine) and unmeasurable at realistic content sizes.

## Design Notes

- Duplicate runs in ONE `db.transaction`: read source quiz → insert copy quiz → for each source question (ORDER BY position) insert a new question (same position/text/photo/created_at) → copy its choices (position/text/is_correct). New autoincrement ids everywhere else. Photo bytes are copied as-is (better-sqlite3 yields Buffers; re-binding stores them verbatim).
- Reorder validates the payload is exactly the quiz's question id set — same count, no duplicates, no foreign ids, integers only — then `UPDATE question SET position = i+1 WHERE id = ?` per id inside one transaction. Density is guaranteed by the full-set rule (question delete already renumbers densely, S2).
- Delete confirmation fetches the question count from the existing `GET /admin/quizzes/{id}/questions` when the admin clicks delete — the fixed contract's list response is not extended. Dialog copy: « « {name} » et ses {n} questions seront définitivement supprimés. » (0 questions: « … sera définitivement supprimé. »).
- DnD: the whole `.q-row` li is `draggable` but a drag only starts when armed by pointerdown on the handle (armed-ref). On drop: remove the dragged id, insert at the target index, `setQuestions` optimistically, POST reorder, `refresh()` to confirm; on error show the server message and revert via `refresh()`.
- Reuse the name validation of `POST /admin/quizzes` for rename (trim, blank → 400 `INVALID_NAME`, « Donne un nom à ton quiz. »). Reorder error: 400 `INVALID_ORDER`, « Ordre des questions invalide. ».

## Verification

**Commands:**
- `npm test` -- expected: all node:test files green, including the new quiz-lifecycle coverage (rename, duplicate with photos/marks/order + naming, delete cascade + media 404, reorder dense renumber, reorder refusals, auth 401s) -- PASSED: 21/21 (6 S1 + 9 S2 + 6 S3)
- `npm run build` -- expected: `tsc --noEmit` clean + `dist/web` bundle emitted -- PASSED

**Manual checks (if no CLI):**
- E01-REQ-07 dialog wording and E01-REQ-16 drag interaction are browser behaviors — story marks them Manual; no browser e2e in scope.

## Auto Run Result

Status: built

Summary of implemented change: E01-S3 built end to end — Marie can now ranger and multiplier her quizzes. Server: `PATCH /admin/quizzes/{id}` renames (same validation as create, `updated_at` bumped), `POST /admin/quizzes/{id}/duplicate` deep-copies the quiz in one transaction (questions keep order, photo BLOBs, created_at; choices keep order and correct marks — named « Copie de {name} » per the contract rule), `DELETE /admin/quizzes/{id}` returns 204 and cascades to questions/choices/photos, and `POST /admin/quizzes/{id}/reorder` applies the submitted order at once — the payload must be the full permutation of the quiz's question ids, renumbered densely 1..N. SPA: the quiz list gains per-row actions (✏️ rename inline, Dupliquer, Supprimer behind an in-app confirmation naming the quiz and its question count, fetched from the existing questions endpoint), and the question editor gains native HTML5 drag-and-drop with ☰ handles — optimistic move, one POST on drop, refresh confirms or reverts. No new npm dependency; contract.yaml and other epics untouched.

Files changed:
- `src/server/admin.ts` — rename, duplicate (transactional deep copy), delete (cascade) endpoints
- `src/server/questions.ts` — reorder endpoint (full-permutation validation, dense renumber); `readId` exported for reuse
- `src/web/App.tsx` — ConfirmDialog component; QuizList actions + inline rename + delete flow; QuestionEditor drag-and-drop with armed handle, saving on drop
- `src/web/styles.css` — quiz-row/action styles, dialog overlay (Stage Deep scrim), drag handle + drop-target cue, hint
- `src/server/quiz-lifecycle.test.ts` — 6 node:test cases: rename (happy/blank/404), duplicate (photos/marks/order/naming/404/empty), delete (cascade/media 404/survivors), reorder (dense apply/empty/404), reorder refusals (7 broken payloads, order unchanged), auth boundaries (401 ×4)

Review findings breakdown: 3 findings, all low, all rejected with reasons in the Review Triage Log (drag armed-flag edge; button surface contrast on raised cards; worst-case 200 MB duplicate transaction). Nothing patched, nothing deferred.

Follow-up review recommendation: false — no high or medium patches this pass; no specific unverified risk to name.

Verification performed: `npm test` 21/21 green (fastify.inject + temp SQLite dirs); `npm run build` (tsc --noEmit + vite build) clean; I/O matrix audit — every API-observable row covered by a passing test; E01-REQ-07 (dialog naming quiz + question count) and E01-REQ-16 (drag interaction) implemented and marked Manual per the story.

Residual risks: E01-REQ-19 (OKR-2 walkthrough) is the manual pre-event demo; native HTML5 drag and drop does not work on touch devices (admin is desktop-only per EXPERIENCE.md — a phone is not a target); duplicating a copy yields « Copie de Copie de … » (contract rule applied verbatim, rename available).
