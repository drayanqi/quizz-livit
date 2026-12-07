---
type: epic
title: "Admin content studio"
parent: "initiative-quizz-livit"
covers: ["CAP-1"]
okrs: ["OKR-2"]
invariants: ["INV-3"]
sources:
  - "_bmad-output/initiative-quizz-livit/forge-quizz-livit/forge-quizz-livit.md"
companions: []
after: []
refined: false
risk: medium
---

# Admin content studio

## Description

A non-developer admin signs in behind one shared password and creates as many quizzes as she wants; a quiz holds ~40 questions, and each question carries a photo displayed large, the question text, 4 answer choices, and the correct one marked. This epic produces and owns the quiz/question data model every other epic consumes.

## Outcome

The admin prepares the evening's content unassisted before the event (OKR-2).

## OKRs

| ID | Measure | Baseline | Passable | Good | Excellent | How Measured | Owning Stories |
| --- | --- | --- | --- | --- | --- | --- | --- |
| OKR-2 | The admin prepares the full quiz content unassisted | No content tool exists | She creates a ~40-question quiz, photos included, without developer help | — | — | Admin walkthrough demo before the event | S-TBD |

## Invariants

- **INV-3 — Single correct answer:** Every question shall have exactly one correct answer among exactly 4 choices.

## Done when

- The admin alone creates a ~40-question quiz including photos and correct answers (OKR-2 Passable).
- Every saved question holds exactly one marked correct answer out of 4 choices (INV-3).
- Uploaded photos are size-limited server-side so the player lobby preload stays fast.

## Boundaries

- Non-goal: multi-user accounts, emails, password recovery.
- Non-goal: question authoring assistance or content generation.
- Touch point: quiz/question data model — this epic produces and owns it; consumed by epic-player-join, epic-live-game-loop, epic-player-recap.

## References

- parent — _bmad-output/initiative-quizz-livit/initiative-quizz-livit.md, section Capabilities
- source — _bmad-output/initiative-quizz-livit/forge-quizz-livit/forge-quizz-livit.md, Locked (admin editor, question shape)

## Notes

- Assumption: photo size limit (server-side downscale or reject) chosen during build.
- Assumption: admin area lives on the same deployment as the player app; the password gates only the admin area.
