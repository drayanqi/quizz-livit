---
type: epic
title: "Player recap"
parent: "initiative-quizz-livit"
covers: ["CAP-4"]
okrs: []
invariants: ["INV-5", "INV-6", "INV-7"]
sources:
  - "_bmad-output/initiative-quizz-livit/forge-quizz-livit/forge-quizz-livit.md"
companions:
  - "_bmad-output/initiative-quizz-livit/tickets/epic-player-recap/contract.yaml"
  - "_bmad-output/initiative-quizz-livit/arch-spine-quizz-livit/arch-spine-quizz-livit.md"
  - "_bmad-output/initiative-quizz-livit/ux-system-quizz-livit/ux-system-quizz-livit.md"
  - "_bmad-output/initiative-quizz-livit/ux-system-quizz-livit/EXPERIENCE.md"
  - "_bmad-output/initiative-quizz-livit/ux-system-quizz-livit/DESIGN.md"
after: ["epic-live-game-loop"]
refined: true
risk: low
---

# Player recap

## Description

When the quiz ends, each player sees a per-question recap: whether their answer was right and at what position they answered. The exact metrics are deliberately open — the forge flagged them "to be redefined later" — and settle at epic refinement.

## Outcome

Players relive their quiz question by question right after it ends.

## Invariants

- **INV-5 — UUID identity:** The player app shall identify players by a UUID in localStorage, with no accounts or passwords. *(added at refinement: the recap is keyed by it)*
- **INV-6 — French player UI:** Player-facing screens, the projected screen included, shall display only French.
- **INV-7 — Browser only:** The product shall run only in a web browser, responsive, with no native app.

## Requirements

- **E04-REQ-01 — Recap endpoint:** WHEN a client requests a recap by UUID, the server shall return every question of the quiz in order with the player's result — read-only.
- **E04-REQ-02 — Answered question result:** WHERE the player answered, the recap shall show right or wrong and the answer position — 1 = fastest of that question.
- **E04-REQ-03 — Recap screen:** WHEN the player opens `/play/recap`, the app shall list the questions (photo or LIVIT logo, text) with the per-question result, in French. (INV-6, INV-7)
- **E04-REQ-04 — End-of-game CTA:** WHEN the game ends, each phone shall show its final rank and a recap call-to-action that opens `/play/recap`.
- **E04-REQ-05 — Recap anytime:** IF the player reopens the URL after the quiz, THEN the recap shall still be there, keyed by the localStorage UUID — nothing retyped. (INV-5)
- **E04-REQ-06 — Missed question result:** WHERE the player missed the question, the recap shall show « Pas de réponse — 0 pt ».

## Story Coverage Matrix

| Story | Chunky Vertical Slice | Requirements Covered | Binding Invariants | OKRs Moved |
| --- | --- | --- | --- | --- |
| **S1 — Le récap question par question** | The read path lands: every question of the played quiz, answered or missed, rendered on /play/recap in French | E04-REQ-01..03, E04-REQ-05, E04-REQ-06 | INV-5, INV-6, INV-7 | — |
| **S2 — Du podium au récap** | At game end each phone shows its rank and the CTA; the podium → recap walk works on a real played quiz | E04-REQ-04, E04-REQ-05 | INV-5, INV-6 | — |

No OKR moves here (CAP-4 carries none in the initiative table); the recap is the evening's epilogue, verified by manual walkthrough.

## Done when

- After a played quiz, each player opens their recap and sees per-question correctness and answer position, in French, in the browser.

## Boundaries

- Non-goal: aggregate or global statistics dashboard.
- Non-goal: sharing or exporting results.
- Touch point: recorded answers and answer positions — consumed; owner: epic-live-game-loop.

## References

- parent — _bmad-output/initiative-quizz-livit/initiative-quizz-livit.md, section Capabilities
- contract — _bmad-output/initiative-quizz-livit/tickets/epic-player-recap/contract.yaml
- architecture — _bmad-output/initiative-quizz-livit/arch-spine-quizz-livit/arch-spine-quizz-livit.md, sections AD-4, Capability map, Contract index
- design — _bmad-output/initiative-quizz-livit/ux-system-quizz-livit/EXPERIENCE.md, sections Information Architecture, State Patterns
- design — _bmad-output/initiative-quizz-livit/ux-system-quizz-livit/DESIGN.md
- source — _bmad-output/initiative-quizz-livit/forge-quizz-livit/forge-quizz-livit.md, Locked (post-quiz recap)

## Notes

- Question settled 2026-12-07 (at Hugo's delegation): « What does "position" mean in the recap? » — answer order (speed rank within the question, 1 = fastest), exactly what EXPERIENCE.md Flow 2 already shows (« 2e — 912 pts »); rank among players appears separately as the podium rank (E04-REQ-04).
- Decision: 2026-12-07 (at Hugo's delegation) — epic refined headless; no prd-epic needed: the forge, the UX system and the spine settle every product and UX question for this epic. The payload lands in [contract.yaml](contract.yaml) (E01 precedent).
- Decision: 2026-12-07 (at Hugo's delegation) — INV-5 added to this epic's invariants: the recap is keyed by the localStorage UUID, so identity binds the read path.
- Decision: 2026-12-07 (at Hugo's delegation) — missed questions derive from missing answer rows (E03 writes none); the recap stays a pure read path, as the boundaries require.
- Assumption: story split — S1 the read path and screen, S2 the podium-to-recap road; both are small but separately verifiable journeys.
