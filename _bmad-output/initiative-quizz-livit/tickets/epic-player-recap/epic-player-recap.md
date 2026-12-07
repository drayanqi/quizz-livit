---
type: epic
title: "Player recap"
parent: "initiative-quizz-livit"
covers: ["CAP-4"]
okrs: []
invariants: ["INV-6", "INV-7"]
sources:
  - "_bmad-output/initiative-quizz-livit/forge-quizz-livit/forge-quizz-livit.md"
companions: []
after: ["epic-live-game-loop"]
refined: false
risk: low
---

# Player recap

## Description

When the quiz ends, each player sees a per-question recap: whether their answer was right and at what position they answered. The exact metrics are deliberately open — the forge flagged them "to be redefined later" — and settle at epic refinement.

## Outcome

Players relive their quiz question by question right after it ends.

## Invariants

- **INV-6 — French player UI:** Player-facing screens, the projected screen included, shall display only French.
- **INV-7 — Browser only:** The product shall run only in a web browser, responsive, with no native app.

## Done when

- After a played quiz, each player opens their recap and sees per-question correctness and answer position, in French, in the browser.

## Boundaries

- Non-goal: aggregate or global statistics dashboard.
- Non-goal: sharing or exporting results.
- Touch point: recorded answers and answer positions — consumed; owner: epic-live-game-loop.

## References

- parent — _bmad-output/initiative-quizz-livit/initiative-quizz-livit.md, section Capabilities
- source — _bmad-output/initiative-quizz-livit/forge-quizz-livit/forge-quizz-livit.md, Locked (post-quiz recap)

## Notes

- Open question: What does "position" mean in the recap — answer order (speed rank), rank among players, or another metric? Owner: Hugo, settled at epic refinement.
