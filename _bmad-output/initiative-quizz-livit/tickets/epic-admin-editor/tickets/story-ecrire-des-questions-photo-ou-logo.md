---
id: 2
type: story
title: "Écrire des questions, photo ou logo"
parent: epic-admin-editor
covers: [E01-REQ-09, E01-REQ-10, E01-REQ-11, E01-REQ-12, E01-REQ-13, E01-REQ-14, E01-REQ-15, E01-REQ-17, E01-REQ-18, E01-REQ-19]
okrs: [OKR-2]
invariants: [INV-3]
context: [_bmad-output/initiative-quizz-livit/ux-system-quizz-livit/EXPERIENCE.md, _bmad-output/initiative-quizz-livit/ux-system-quizz-livit/DESIGN.md, _bmad-output/initiative-quizz-livit/arch-spine-quizz-livit/arch-spine-quizz-livit.md, _bmad-output/initiative-quizz-livit/tickets/epic-admin-editor/contract.yaml]
after: [1]
refined: true
hitl: false
risk: medium
---

# Écrire des questions, photo ou logo

## Description

Building in the editor shell story 1 creates, Marie adds, previews and saves complete questions with or without photos — no photo displays the LIVIT logo — and is blocked cleanly when something is missing or too heavy. This story owns the question and choice tables plus the `/media` photo serving of the contract.

## Requirements

- **E01-REQ-09 — Save question:** WHEN the admin saves a question, the app shall store it with its text, 4 choices, correct mark and photo when present.
- **E01-REQ-10 — Exactly 4 choices:** The editor shall require exactly 4 answer choices per question. (INV-3)
- **E01-REQ-11 — Correct mark required:** IF the admin saves a question without a marked correct answer, THEN the editor shall refuse the save with « Marque la bonne réponse ». (INV-3)
- **E01-REQ-12 — Incomplete question refused:** IF the question text or one choice is missing, THEN the editor shall refuse the save with an inline error.
- **E01-REQ-13 — Photo optional, logo fallback:** WHERE a question has no photo, the app shall display the LIVIT logo as the question image.
- **E01-REQ-14 — Photo weight limit:** IF the admin uploads a photo over the 2 Mo server-side limit, THEN the editor shall refuse it with « Photo trop lourde (max 2 Mo) ».
- **E01-REQ-15 — Question cap:** WHEN a quiz holds 100 questions, THEN the editor shall refuse to add a 101st.
- **E01-REQ-17 — Question preview:** WHEN the admin previews a question, the app shall render image, text and 4 choices as a player sees them.
- **E01-REQ-18 — Delete question:** WHEN the admin deletes a question, the app shall remove it and its photo from the quiz.
- **E01-REQ-19 (OKR-2) — Walkthrough proof:** WHEN the pre-event walkthrough runs, the admin shall create a ~40-question quiz with photos in the editor without developer help.

## Invariants & Boundaries

- Binding invariants: `INV-3` (single correct answer — one marked correct choice among exactly 4).
- Must not change: the data contract consumed by E02–E04 ([contract.yaml](../../contract.yaml)); photos display as uploaded, no cropping (epic boundary).

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E01-REQ-09 | Complete question + photo saved | Stored with text, choices, mark, photo | Automated test |
| E01-REQ-10 | Editor form | Exactly 4 choice fields, no more, no fewer | Manual check |
| E01-REQ-11 | Save without a marked correct answer | Refused: « Marque la bonne réponse » | Negative test |
| E01-REQ-12 | Question text or one choice missing | Refused with an inline error, typed fields kept | Negative test |
| E01-REQ-13 | Question saved without photo | LIVIT logo displays where the photo would | Manual check |
| E01-REQ-14 | Photo over 2 Mo uploaded | Refused: « Photo trop lourde (max 2 Mo) », typed text kept | Negative test |
| E01-REQ-15 | 101st question on a full quiz | Refused | Negative test |
| E01-REQ-17 | Preview opened | Image (photo or logo), text, 4 choices as a player sees them | Manual check |
| E01-REQ-18 | Question deleted | Question and its photo removed | Automated test |
| E01-REQ-19 | Pre-event walkthrough | Full ~40-question quiz with photos, unassisted | Manual demo (Hugo + admin) |

Verify: In the editor, save a complete question with a photo and one without (the logo shows); saving without a correct mark or with a missing field is refused; a photo over 2 Mo is refused with the typed text kept; the preview renders both exactly as players will see them.

## References

- parent — _bmad-output/initiative-quizz-livit/tickets/epic-admin-editor/epic-admin-editor.md, section Requirements
- design — _bmad-output/initiative-quizz-livit/ux-system-quizz-livit/EXPERIENCE.md#component-patterns
- design — _bmad-output/initiative-quizz-livit/ux-system-quizz-livit/EXPERIENCE.md#state-patterns
- design — _bmad-output/initiative-quizz-livit/ux-system-quizz-livit/EXPERIENCE.md#voice-and-tone
- design — _bmad-output/initiative-quizz-livit/ux-system-quizz-livit/EXPERIENCE.md#key-flows
- design — _bmad-output/initiative-quizz-livit/ux-system-quizz-livit/DESIGN.md
- architecture — _bmad-output/initiative-quizz-livit/arch-spine-quizz-livit/arch-spine-quizz-livit.md (AD-2, AD-4, Consistency conventions: photo storage)
- architecture — _bmad-output/initiative-quizz-livit/tickets/epic-admin-editor/contract.yaml (schema: question, choice; rules)

## Notes

- Decision: 2026-12-07 — Photo over 2 Mo refused server-side, no downscaling (E01-REQ-14 as worded, Hugo « au plus simple »).
- Decision: 2026-12-07 — The no-photo → LIVIT logo rule rides in E01-REQ-13; Sally's EXPERIENCE.md delta skipped by Hugo.
- Status: 2026-12-07 — built by bmad-build-auto, merged via commit 2e2c99b.
