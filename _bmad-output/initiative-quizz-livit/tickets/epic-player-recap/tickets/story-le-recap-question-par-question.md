---
id: 1
type: story
title: "Le récap question par question"
parent: epic-player-recap
covers: [E04-REQ-01, E04-REQ-02, E04-REQ-03, E04-REQ-05, E04-REQ-06]
okrs: []
invariants: [INV-5, INV-6, INV-7]
context: [_bmad-output/initiative-quizz-livit/ux-system-quizz-livit/EXPERIENCE.md, _bmad-output/initiative-quizz-livit/ux-system-quizz-livit/DESIGN.md, _bmad-output/initiative-quizz-livit/arch-spine-quizz-livit/arch-spine-quizz-livit.md, _bmad-output/initiative-quizz-livit/tickets/epic-player-recap/contract.yaml]
after: []
refined: true
hitl: false
risk: low
---

# Le récap question par question

## Description

The server exposes the read-only recap payload — every question of the played quiz in order, with right-or-wrong and the position at which the player answered; the missed ones show « Pas de réponse — 0 pt » — and `/play/recap` lists it per DESIGN, in French, reachable any time by reopening the URL with nothing retyped. This story owns the whole read path: endpoint, payload and screen.

## Requirements

- **E04-REQ-01 — Recap endpoint:** WHEN a client requests a recap by UUID, the server shall return every question of the quiz in order with the player's result — read-only.
- **E04-REQ-02 — Answered question result:** WHERE the player answered, the recap shall show right or wrong and the answer position — 1 = fastest of that question.
- **E04-REQ-03 — Recap screen:** WHEN the player opens `/play/recap`, the app shall list the questions (photo or LIVIT logo, text) with the per-question result, in French. (INV-6, INV-7)
- **E04-REQ-05 — Recap anytime:** IF the player reopens the URL after the quiz, THEN the recap shall still be there, keyed by the localStorage UUID — nothing retyped. (INV-5)
- **E04-REQ-06 — Missed question result:** WHERE the player missed the question, the recap shall show « Pas de réponse — 0 pt ».

## Invariants & Boundaries

- Binding invariants: `INV-5` (recap keyed by the localStorage UUID), `INV-6` (French), `INV-7` (browser, responsive).
- Must not change: E03's recorded answers (source data) and E01's data model — this story only reads ([contract.yaml](../../contract.yaml), rules: read path only).
- No aggregate or global statistics, no sharing or export (epic boundaries) — one player, their own quiz, full stop.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E04-REQ-01 | GET /api/recap after a played quiz | One entry per question, in quiz order | Automated test |
| E04-REQ-02 | Question answered correctly, 2nd fastest | correct + position « 2e » | Automated test |
| E04-REQ-02 | Question answered wrongly | wrong shown, position kept, 0 pt | Automated test |
| E04-REQ-06 | Question missed (drop, no answer) | « Pas de réponse — 0 pt », correct = null | Automated test |
| E04-REQ-03 | /play/recap opened | Photo or logo, text, result per question, French | Manual check |
| E04-REQ-05 | Reopen the URL later | Recap still there, same UUID, nothing retyped | Manual check |

Verify: After a played quiz, GET the recap by UUID — every question is there in order; answer, wrong answer and missed render as « Bonne réponse — 2e », wrong, and « Pas de réponse — 0 pt »; the screen lists them in French and survives a page reload.

## References

- parent — _bmad-output/initiative-quizz-livit/tickets/epic-player-recap/epic-player-recap.md, section Requirements
- design — _bmad-output/initiative-quizz-livit/ux-system-quizz-livit/EXPERIENCE.md#information-architecture
- design — _bmad-output/initiative-quizz-livit/ux-system-quizz-livit/EXPERIENCE.md#state-patterns (missed question)
- design — _bmad-output/initiative-quizz-livit/ux-system-quizz-livit/DESIGN.md
- architecture — _bmad-output/initiative-quizz-livit/arch-spine-quizz-livit/arch-spine-quizz-livit.md (AD-4, capability map)
- architecture — _bmad-output/initiative-quizz-livit/tickets/epic-player-recap/contract.yaml (payload, rules)
- architecture — _bmad-output/initiative-quizz-livit/tickets/epic-live-game-loop/contract.yaml (consumed: answer rows, position)

## Notes

- Decision: 2026-12-07 (at Hugo's delegation) — 'position' means answer order (speed rank within the question), exactly what EXPERIENCE.md Flow 2 shows (« 2e — 912 pts »); settles the epic's open question.
- Decision: 2026-12-07 (at Hugo's delegation) — missed questions derive (questions without an answer row in E03); no rows are written at recap time — the epic stays a pure read path.
- Status: 2026-12-07 — built by bmad-build-auto, merged via commit 7f72f6d7066c2b7680a3becb71e5a8a129c5116e.
