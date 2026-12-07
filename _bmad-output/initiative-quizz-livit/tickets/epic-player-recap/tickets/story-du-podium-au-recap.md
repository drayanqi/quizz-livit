---
id: 2
type: story
title: "Du podium au récap"
parent: epic-player-recap
covers: [E04-REQ-04, E04-REQ-05]
okrs: []
invariants: [INV-5, INV-6]
context: [_bmad-output/initiative-quizz-livit/ux-system-quizz-livit/EXPERIENCE.md, _bmad-output/initiative-quizz-livit/ux-system-quizz-livit/DESIGN.md, _bmad-output/initiative-quizz-livit/arch-spine-quizz-livit/arch-spine-quizz-livit.md, _bmad-output/initiative-quizz-livit/tickets/epic-player-recap/contract.yaml, _bmad-output/initiative-quizz-livit/tickets/epic-live-game-loop/contract.yaml]
after: [1]
refined: true
hitl: false
risk: low
---

# Du podium au récap

## Description

When the quiz ends, each phone receives its final rank from the podium push and a « Voir mon récap » call-to-action that opens the recap; the full end-of-evening path — last standings, podium, recap — is walked on a real played quiz with the French voice checked against EXPERIENCE. This story consumes E03's podium event on `/play`; the podium push itself (top 3 on the host, per-phone rank payload) is E03's (E03-REQ-20).

## Requirements

- **E04-REQ-04 — End-of-game CTA:** WHEN the game ends, each phone shall show its final rank and a recap call-to-action that opens `/play/recap`.
- **E04-REQ-05 — Recap anytime:** IF the player reopens the URL after the quiz, THEN the recap shall still be there, keyed by the localStorage UUID — nothing retyped. (INV-5)

## Invariants & Boundaries

- Binding invariants: `INV-5` (rank and CTA ride the UUID-identified connection; the recap stays reachable), `INV-6` (French end-of-evening copy).
- Must not change: the podium event payload is E03's contract ([contract.yaml](../../contract.yaml) of epic-live-game-loop, sse_events: podium); this story only consumes it on `/play`.
- The host-side podium (top 3 in Gold) is E03's; nothing host-side changes here.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E04-REQ-04 | Game ends (podium pushed) | Phone shows its final rank + « Voir mon récap » | Manual check |
| E04-REQ-04 | CTA tapped | /play/recap opens on the filled recap | Manual check |
| E04-REQ-05 | Full walk on a real played quiz | Last standings → podium → recap, French throughout | Manual check |
| E04-REQ-05 | Reopen the URL the next day | Rank and recap still there, nothing retyped | Manual check |

Verify: Play a short quiz to the end — every phone shows its rank and the CTA; tap it — the recap from story 1 opens; reopen the URL the next day — the recap is still there.

## References

- parent — _bmad-output/initiative-quizz-livit/tickets/epic-player-recap/epic-player-recap.md, section Requirements
- design — _bmad-output/initiative-quizz-livit/ux-system-quizz-livit/EXPERIENCE.md#state-patterns (podium)
- design — _bmad-output/initiative-quizz-livit/ux-system-quizz-livit/EXPERIENCE.md#key-flows (Flow 5 climax)
- design — _bmad-output/initiative-quizz-livit/ux-system-quizz-livit/DESIGN.md
- architecture — _bmad-output/initiative-quizz-livit/tickets/epic-live-game-loop/contract.yaml (sse_events: podium)
- architecture — _bmad-output/initiative-quizz-livit/tickets/epic-player-recap/contract.yaml (payload: rank)

## Notes

- Assumption: the per-phone rank arrives in E03's podium push (`you: { rank }`); no second fetch is needed before the CTA.
- Assumption: story split — S1 owns the read path and screen, S2 owns the road to it; both are small but separately verifiable journeys.
- Status: 2026-12-07 — built by bmad-build-auto, merged via commit 88e5ffc161f246d3696e6087eda4f635f05a7bfc.
