---
type: epic
title: "Live game loop"
parent: "initiative-quizz-livit"
covers: ["CAP-3"]
okrs: ["OKR-1"]
invariants: ["INV-2", "INV-3", "INV-4", "INV-6", "INV-7"]
sources:
  - "_bmad-output/initiative-quizz-livit/forge-quizz-livit/forge-quizz-livit.md"
companions: []
after: ["epic-player-join"]
refined: false
risk: high
---

# Live game loop

## Description

The host drives the evening from a projected laptop: each question (photo + text + 4 choices) shows on the big screen, a 15 s timer runs, players' taps register with accuracy- and speed-weighted points, then the correct answer and standings reveal before the host chains to the next question. Real-time transport and the timing/scoring model follow the architecture spine.

## Outcome

The host runs a full quiz for 40 concurrent players with no perceptible lag and no dead time between states (OKR-1).

## OKRs

| ID | Measure | Baseline | Passable | Good | Excellent | How Measured | Owning Stories |
| --- | --- | --- | --- | --- | --- | --- | --- |
| OKR-1 | The live quiz feels instant: a player's tap registers with no perceptible delay and the host screen switches states without dead time | Nothing exists | Full ~40-question rehearsal with 40 browser clients and no player-visible lag | Also smooth on venue-average Wi-Fi with phones on the same network | — | Manual observation during a 40-device rehearsal | S-TBD |

## Invariants

- **INV-2 — Minimal question traffic:** IF a question is live, THEN the system shall exchange only answer submissions and next-question triggers.
- **INV-3 — Single correct answer:** Every question shall have exactly one correct answer among exactly 4 choices.
- **INV-4 — One game:** The system shall run at most one game at a time.
- **INV-6 — French player UI:** Player-facing screens, the projected screen included, shall display only French.
- **INV-7 — Browser only:** The product shall run only in a web browser, responsive, with no native app.

## Done when

- A rehearsal completes a full ~40-question quiz at 15 s per question with 40 browser clients, with no player-visible lag in answer registration (OKR-1 Passable).
- During a live question, the network carries only answer submissions and next-question triggers (INV-2).
- Correct-answer reveal and standings display between questions; the host chains to the next question.
- Per-player answers and answer positions are recorded for every played question; a rejoined player's missed questions score 0.
- A second game cannot start while one runs (INV-4).

## Boundaries

- Non-goal: host accounts — single host for the evening.
- Touch point: quiz/question data model — consumed; owner: epic-admin-editor.
- Touch point: player identities and ready state — consumed; owner: epic-player-join.
- Touch point: recorded answers and answer positions — produced and owned by this epic; consumed by epic-player-recap.

## References

- parent — _bmad-output/initiative-quizz-livit/initiative-quizz-livit.md, section Capabilities
- source — _bmad-output/initiative-quizz-livit/forge-quizz-livit/forge-quizz-livit.md, Locked (game loop, preload principle)

## Notes

- Open question: How is the host screen protected against a player opening the host URL? Owner: Hugo.
- Waits on Winston's architecture spine (fresh chat) because real-time transport, timing authority, and scoring are cross-epic contracts.
