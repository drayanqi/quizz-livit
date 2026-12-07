---
id: 2
type: story
title: "Répondre, scorer, révéler"
parent: epic-live-game-loop
covers: [E03-REQ-07, E03-REQ-08, E03-REQ-09, E03-REQ-10, E03-REQ-12, E03-REQ-13, E03-REQ-17, E03-REQ-21]
okrs: [OKR-1]
invariants: [INV-2, INV-3]
context: [_bmad-output/initiative-quizz-livit/ux-system-quizz-livit/EXPERIENCE.md, _bmad-output/initiative-quizz-livit/ux-system-quizz-livit/DESIGN.md, _bmad-output/initiative-quizz-livit/arch-spine-quizz-livit/arch-spine-quizz-livit.md, _bmad-output/initiative-quizz-livit/tickets/epic-live-game-loop/contract.yaml]
after: [1]
refined: true
hitl: false
risk: high
---

# Répondre, scorer, révéler

## Description

A tap locks the tile with « Réponse enregistrée » instantly and POSTs the answer once; the server timestamps on receipt, refuses duplicates and latecomers, scores 500–1000 points by remaining time, persists every answer before the reveal, ticks the answered count on the stream, and each phone learns its own result at the reveal — « 2e — 912 pts » or « Pas de réponse — 0 pt ». This story owns the answer path: the scoring constants and the answer table of the contract.

## Requirements

- **E03-REQ-07 — Answer submission:** WHEN a player taps a tile, the client shall lock it instantly with « Réponse enregistrée » (optimistic, no confirm dialog) and POST the answer once.
- **E03-REQ-08 — One answer per player:** IF a second answer arrives from the same player for the live question, THEN the server shall refuse it — the first stands.
- **E03-REQ-09 — Late answer refused:** IF an answer arrives after the question closed, THEN the server shall refuse it and count it missed — « Pas de réponse — 0 pt ».
- **E03-REQ-10 — Speed-weighted scoring:** WHEN the reveal computes, a correct answer shall earn 500 + round(500 × remaining_ms / 15 000) points and a wrong or missing one 0.
- **E03-REQ-12 — Personal result:** WHEN the reveal arrives, each phone shall show right or wrong, points and position — « 2e — 912 pts » — or « Pas de réponse — 0 pt ».
- **E03-REQ-13 — Answer count:** WHILE a question is live, the server shall push the answered count as it grows, on the stream opened at join.
- **E03-REQ-17 — Answers persisted:** WHEN the server records an answer, it shall persist it in SQLite with question, choice, time and points before the reveal. (AD-4)
- **E03-REQ-21 (OKR-1) — Rehearsal proof:** WHEN the 40-device rehearsal runs, a full ~40-question quiz shall complete at 15 s per question with 40 browser clients and no player-visible lag in answer registration.

## Invariants & Boundaries

- Binding invariants: `INV-2` (the answer POST is one of the only two client-initiated calls allowed during a live question), `INV-3` (correctness judged against E01's single marked choice).
- Must not change: the answer payload and scoring rules are this epic's contract, consumed as-is by epic-player-recap ([contract.yaml](../../contract.yaml), rules).
- The tap is one-way: no resubmit, no un-answer (EXPERIENCE banned patterns); the server enforces first-answer-stands regardless of the client.
- Missed questions leave no answer row — the recap derives them (E04's read path).

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E03-REQ-07 | Tap on a tile | Tile pressed + « Réponse enregistrée » instantly; exactly one POST on the wire | Automated test |
| E03-REQ-08 | Second POST, same player, same question | Refused, first answer stands | Negative test |
| E03-REQ-09 | POST after the reveal | Refused; « Pas de réponse — 0 pt » shown | Negative test |
| E03-REQ-10 | Correct answer at 1 s elapsed | 967 points (remaining 14 000 ms) | Automated test |
| E03-REQ-10 | Correct answer at 14 s elapsed | 533 points (remaining 1 000 ms) | Automated test |
| E03-REQ-10 | Wrong answer or no answer | 0 point | Automated test |
| E03-REQ-12 | Reveal on a phone | Right/wrong + points + position (« 2e — 912 pts ») or « Pas de réponse — 0 pt » | Manual check |
| E03-REQ-13 | Players answer during a live question | answer_count ticks up on the stream | Automated test |
| E03-REQ-17 | Process killed right after answers, before reveal | Answers still recorded, reveal computes correctly | Automated test |
| E03-REQ-21 | 40-device rehearsal | No player-visible lag in answer registration | Manual demo (rehearsal) |

Verify: Answer at 1 s and at 14 s on two phones — ~967 and ~533 points on the reveal, positions 1st and 2nd; a duplicate tap changes nothing; a late POST is refused with « Pas de réponse — 0 pt »; kill the server before the reveal — the answers survive and the reveal scores them right.

## References

- parent — _bmad-output/initiative-quizz-livit/tickets/epic-live-game-loop/epic-live-game-loop.md, section Requirements
- design — _bmad-output/initiative-quizz-livit/ux-system-quizz-livit/EXPERIENCE.md#component-patterns (answer tile, timer)
- design — _bmad-output/initiative-quizz-livit/ux-system-quizz-livit/EXPERIENCE.md#key-flows (Flow 2 — Karim répond)
- design — _bmad-output/initiative-quizz-livit/ux-system-quizz-livit/EXPERIENCE.md#interaction-primitives
- architecture — _bmad-output/initiative-quizz-livit/arch-spine-quizz-livit/arch-spine-quizz-livit.md (AD-3, AD-4)
- architecture — _bmad-output/initiative-quizz-livit/tickets/epic-live-game-loop/contract.yaml (rules: scoring, position; sse_events: reveal, answer_count)

## Notes

- Decision: 2026-12-07 (at Hugo's delegation) — scoring constants (the spine's deferred decision): 500 base + up to 500 speed bonus, round(500 × remaining/15 000); simple to announce on stage (« jusqu'à 1 000 points, les plus rapides d'abord »), max 1 000, min 500 for a correct answer.
- Decision: 2026-12-07 (at Hugo's delegation) — a late answer is refused, not half-credited: the question closed, the phone already shows the reveal; the missed path is the honest one (and the recap renders it).
- Assumption: the server clock is the timing authority; phones run the countdown locally only for display (opened_at/reveal_at from the question_open event).
- Status: 2026-12-07 — built by bmad-build-auto, merged via commit a4908fc.
