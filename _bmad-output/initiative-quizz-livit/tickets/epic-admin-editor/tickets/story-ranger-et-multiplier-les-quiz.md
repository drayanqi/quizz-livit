---
id: 3
type: story
title: "Ranger et multiplier les quiz"
parent: epic-admin-editor
covers: [E01-REQ-05, E01-REQ-06, E01-REQ-07, E01-REQ-08, E01-REQ-16, E01-REQ-19]
okrs: [OKR-2]
invariants: []
context: [_bmad-output/initiative-quizz-livit/ux-system-quizz-livit/EXPERIENCE.md, _bmad-output/initiative-quizz-livit/ux-system-quizz-livit/DESIGN.md, _bmad-output/initiative-quizz-livit/tickets/epic-admin-editor/contract.yaml]
after: [1, 2]
refined: true
hitl: false
risk: low
---

# Ranger et multiplier les quiz

## Description

Marie reorders the questions story 2 saved by drag and drop with the new order saved at once, then duplicates, renames and deletes quizzes behind a safe confirmation naming the quiz and its question count. Deletion removes the quiz with its questions and photos.

## Requirements

- **E01-REQ-05 — Rename quiz:** WHEN the admin submits a new name for a quiz, the app shall rename that quiz.
- **E01-REQ-06 — Duplicate quiz:** WHEN the admin duplicates a quiz, the app shall copy its questions — order, photos, marks — and name the copy « Copie de {name} ».
- **E01-REQ-07 — Delete confirmation:** WHEN the admin asks to delete a quiz, the app shall first show a confirmation naming the quiz and its question count.
- **E01-REQ-08 — Delete quiz:** WHEN the admin confirms the deletion, the app shall remove the quiz with its questions and photos.
- **E01-REQ-16 — Drag-and-drop reorder:** WHEN the admin drops a question on a new position, the editor shall save the new order at once.
- **E01-REQ-19 (OKR-2) — Walkthrough proof:** WHEN the pre-event walkthrough runs, the admin shall create a ~40-question quiz with photos in the editor without developer help.

## Invariants & Boundaries

- Must not change: the data contract consumed by E02–E04 ([contract.yaml](../../contract.yaml)); positions stay dense 1-based after any reorder.
- Concurrent edits are out (epic boundary): the reorder API trusts the admin's client view.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E01-REQ-05 | New name submitted for a quiz | Quiz renamed in the list | Automated test |
| E01-REQ-06 | Duplicate on a quiz with photos | Full copy named « Copie de {name} », order/photos/marks kept | Automated test |
| E01-REQ-07 | Delete asked on a quiz | Confirmation names the quiz and its question count | Manual check |
| E01-REQ-08 | Deletion confirmed | Quiz, questions and photos removed; list shows what survives | Automated test |
| E01-REQ-16 | Question dropped on a new position | New order saved at once, no separate save step | Manual check |
| E01-REQ-19 | Pre-event walkthrough | Content managed unassisted through the event prep | Manual demo (Hugo + admin) |

Verify: Drag question 12 between questions 3 and 4 — the order sticks at once; duplicating a quiz yields « Copie de … » with identical content; deleting a quiz asks a confirmation naming it and its question count, then the list shows what survives.

## References

- parent — _bmad-output/initiative-quizz-livit/tickets/epic-admin-editor/epic-admin-editor.md, section Requirements
- design — _bmad-output/initiative-quizz-livit/ux-system-quizz-livit/EXPERIENCE.md#information-architecture
- design — _bmad-output/initiative-quizz-livit/ux-system-quizz-livit/DESIGN.md
- architecture — _bmad-output/initiative-quizz-livit/tickets/epic-admin-editor/contract.yaml (schema: quiz, question.position; api: reorder, duplicate)

## Notes

- Assumption: drag-and-drop uses a standard library widget rather than custom code; exact choice is build detail (Amelia's plan).
- Decision: 2026-12-07 — built with native HTML5 drag and drop (armed ☰ handle), no new npm dependency — the story's "standard library widget" assumption resolves to the platform's own DnD.
- Status: 2026-12-07 — built by bmad-build-auto, merged via commit 29b36c2.
