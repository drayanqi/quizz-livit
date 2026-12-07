---
type: epic
title: "Admin content studio"
parent: "initiative-quizz-livit"
covers: ["CAP-1"]
okrs: ["OKR-2"]
invariants: ["INV-3"]
sources:
  - "_bmad-output/initiative-quizz-livit/forge-quizz-livit/forge-quizz-livit.md"
companions:
  - "_bmad-output/initiative-quizz-livit/tickets/epic-admin-editor/prd-epic-admin-editor/prd-epic-admin-editor.md"
  - "_bmad-output/initiative-quizz-livit/tickets/epic-admin-editor/contract.yaml"
  - "_bmad-output/initiative-quizz-livit/arch-spine-quizz-livit/arch-spine-quizz-livit.md"
  - "_bmad-output/initiative-quizz-livit/ux-system-quizz-livit/ux-system-quizz-livit.md"
  - "_bmad-output/initiative-quizz-livit/ux-system-quizz-livit/EXPERIENCE.md"
  - "_bmad-output/initiative-quizz-livit/ux-system-quizz-livit/DESIGN.md"
after: []
refined: true
risk: medium
---

# Admin content studio

## Description

A non-developer admin signs in behind one shared password and creates as many quizzes as she wants; a quiz holds up to 100 questions, and each question carries a photo displayed large when present — the LIVIT logo otherwise — the question text, 4 answer choices, and the correct one marked. She reorders questions by drag and drop, previews them exactly as players will see them, and manages the quiz list (duplicate, rename, delete behind confirmation). This epic produces and owns the quiz/question/choice data model every other epic consumes; the photo-optional wording is agreed with Hugo, 2026-12-07 (prd-epic, Changes to the parent).

## Outcome

The admin prepares the evening's content unassisted before the event (OKR-2).

## OKRs

| ID | Measure | Baseline | Passable | Good | Excellent | How Measured | Owning Stories |
| --- | --- | --- | --- | --- | --- | --- | --- |
| OKR-2 | The admin prepares the full quiz content unassisted | No content tool exists | She creates a ~40-question quiz, photos included, without developer help | — | — | Admin walkthrough demo before the event | S1, S2, S3 |

## Invariants

- **INV-3 — Single correct answer:** Every question shall have exactly one correct answer among exactly 4 choices.

## Requirements

- **E01-REQ-01 — Password gate:** WHEN a visitor submits the shared password on `/admin`, the app shall show the quiz list.
- **E01-REQ-02 — Wrong password:** IF the submitted password is wrong, THEN the app shall show an inline error and stay on the gate.
- **E01-REQ-03 — Create quiz:** WHEN the admin submits a new quiz name, the app shall create the quiz and open its question editor.
- **E01-REQ-04 — Quiz list:** WHEN the admin opens the quiz list, the app shall show every quiz by name.
- **E01-REQ-05 — Rename quiz:** WHEN the admin submits a new name for a quiz, the app shall rename that quiz.
- **E01-REQ-06 — Duplicate quiz:** WHEN the admin duplicates a quiz, the app shall copy its questions — order, photos, marks — and name the copy « Copie de {name} ».
- **E01-REQ-07 — Delete confirmation:** WHEN the admin asks to delete a quiz, the app shall first show a confirmation naming the quiz and its question count.
- **E01-REQ-08 — Delete quiz:** WHEN the admin confirms the deletion, the app shall remove the quiz with its questions and photos.
- **E01-REQ-09 — Save question:** WHEN the admin saves a question, the app shall store it with its text, 4 choices, correct mark and photo when present.
- **E01-REQ-10 — Exactly 4 choices:** The editor shall require exactly 4 answer choices per question. (INV-3)
- **E01-REQ-11 — Correct mark required:** IF the admin saves a question without a marked correct answer, THEN the editor shall refuse the save with « Marque la bonne réponse ». (INV-3)
- **E01-REQ-12 — Incomplete question refused:** IF the question text or one choice is missing, THEN the editor shall refuse the save with an inline error.
- **E01-REQ-13 — Photo optional, logo fallback:** WHERE a question has no photo, the app shall display the LIVIT logo as the question image.
- **E01-REQ-14 — Photo weight limit:** IF the admin uploads a photo over the 2 Mo server-side limit, THEN the editor shall refuse it with « Photo trop lourde (max 2 Mo) ».
- **E01-REQ-15 — Question cap:** WHEN a quiz holds 100 questions, THEN the editor shall refuse to add a 101st.
- **E01-REQ-16 — Drag-and-drop reorder:** WHEN the admin drops a question on a new position, the editor shall save the new order at once.
- **E01-REQ-17 — Question preview:** WHEN the admin previews a question, the app shall render image, text and 4 choices as a player sees them.
- **E01-REQ-18 — Delete question:** WHEN the admin deletes a question, the app shall remove it and its photo from the quiz.
- **E01-REQ-19 (OKR-2) — Walkthrough proof:** WHEN the pre-event walkthrough runs, the admin shall create a ~40-question quiz with photos in the editor without developer help.
- **E01-REQ-20 — Password throttling:** IF more than 10 password attempts arrive within one minute, THEN the app shall refuse further attempts until the window resets.

## Story Coverage Matrix

| Story | Chunky Vertical Slice | Requirements Covered | Binding Invariants | OKRs Moved |
| --- | --- | --- | --- | --- |
| **S1 — La porte et le premier quiz** | Marie passes the shared-password gate and creates a named quiz from an empty list | E01-REQ-01..04, E01-REQ-20 | — | OKR-2 |
| **S2 — Écrire des questions, photo ou logo** | Marie adds, previews and saves complete questions with or without photos, blocked cleanly when something is missing or too heavy | E01-REQ-09..15, E01-REQ-17, E01-REQ-18 | INV-3 | OKR-2 |
| **S3 — Ranger et multiplier les quiz** | Marie reorders by drag and drop, then duplicates, renames and deletes quizzes behind a safe confirmation | E01-REQ-05..08, E01-REQ-16 | — | OKR-2 |
| **S1 + S2 + S3** | Pre-event walkthrough demo — the demo needs all three | E01-REQ-19 | — | OKR-2 |

## Done when

- The admin alone creates a ~40-question quiz including photos and correct answers (OKR-2 Passable, E01-REQ-19).
- Every saved question holds exactly one marked correct answer out of 4 choices (INV-3, E01-REQ-10, E01-REQ-11).
- Uploaded photos are size-limited server-side at 2 Mo so the player lobby preload stays fast (E01-REQ-14).
- Dropping a question on a new position saves the new order at once (E01-REQ-16).
- Duplicating a quiz copies its questions — order, photos, marks — as « Copie de {name} » (E01-REQ-06).

## Boundaries

- Non-goal: multi-user accounts, emails, password recovery.
- Non-goal: question authoring assistance or content generation.
- Non-goal: photo cropping — photos display as uploaded.
- Non-goal: concurrent multi-admin editing — one admin prepares the content, one evening.
- Touch point: quiz/question data model — this epic produces and owns it; consumed by epic-player-join, epic-live-game-loop, epic-player-recap.

## References

- parent — _bmad-output/initiative-quizz-livit/initiative-quizz-livit.md, section Capabilities
- prd — _bmad-output/initiative-quizz-livit/tickets/epic-admin-editor/prd-epic-admin-editor/prd-epic-admin-editor.md, section Requirements
- architecture — _bmad-output/initiative-quizz-livit/arch-spine-quizz-livit/arch-spine-quizz-livit.md, sections AD-2, AD-4, Contract index
- design — _bmad-output/initiative-quizz-livit/ux-system-quizz-livit/EXPERIENCE.md, sections Voice and Tone, Information Architecture
- design — _bmad-output/initiative-quizz-livit/ux-system-quizz-livit/DESIGN.md
- source — _bmad-output/initiative-quizz-livit/forge-quizz-livit/forge-quizz-livit.md, Locked (admin editor, question shape)

## Notes

- Decision: 2026-12-07 — Photo weight limit set by Hugo: 2 Mo server-side (settles E01-OQ-1; sized to keep the INV-1 lobby preload fast).
- Parked: photo crop is out by assumption — photos display as uploaded; reopened only if the admin asks during build (prd-epic, E01-OQ-2).
- Question answered 2026-12-07 by epic-live-game-loop's refinement (was an open question owned there): may the host pick a zero-question quiz at game time — no; a quiz with no question cannot host a game, creation is refused with a French message (E03-REQ-02).
- Decision: 2026-12-07 — Admin password mechanism set by Hugo (simplest that satisfies E01-REQ-02): login POST + HttpOnly session cookie — native basic auth cannot render the inline error — with a max of 10 login attempts per minute (E01-REQ-20).
- Decision: 2026-12-07 — The shared password value is generated once and lives only in the Compose environment, never in the tree.
- Decision: 2026-12-07 — Hugo skips the E01 arch-epic and the Sally handoff (« je te fais confiance », « faisons au plus simple »): the data model settles in contract.yaml under the spine's conventions, and the no-photo → LIVIT logo rule rides in E01-REQ-13.
- Assumption: admin area lives on the same deployment as the player app; the password gates only the admin area.
- Decision: 2026-12-07 — Epic refined from the final prd-epic-admin-editor; Requirements E01-REQ-01..19 adopted verbatim; photo-optional wording adopted per its Changes to the parent.
