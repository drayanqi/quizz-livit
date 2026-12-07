---
id: 3
type: story
title: "Quarante joueurs, zéro rupture"
parent: epic-live-game-loop
covers: [E03-REQ-18, E03-REQ-21, E03-REQ-23, E03-REQ-24]
okrs: [OKR-1]
invariants: [INV-2]
context: [_bmad-output/initiative-quizz-livit/ux-system-quizz-livit/EXPERIENCE.md, _bmad-output/initiative-quizz-livit/arch-spine-quizz-livit/arch-spine-quizz-livit.md, _bmad-output/initiative-quizz-livit/tickets/epic-live-game-loop/contract.yaml, _bmad-output/initiative-quizz-livit/tickets/epic-player-join/contract.yaml]
after: [1, 2]
refined: true
hitl: false
risk: medium
---

# Quarante joueurs, zéro rupture

## Description

The loop survives the venue: a process restart mid-game restores everything from SQLite and pushes a past-due reveal at once; a dropped phone reconnects onto the live question behind the « Reconnexion… ton score est gardé » overlay, score kept, missed questions at 0; 40 concurrent clients play a full quiz with no player-visible lag and the wire carries only what INV-2 allows. This is the rehearsal story (OKR-1 Passable).

## Requirements

- **E03-REQ-18 — Restart keeps the game:** IF the app process restarts mid-game, THEN the server shall restore the game state from SQLite. (AD-4)
- **E03-REQ-21 (OKR-1) — Rehearsal proof:** WHEN the 40-device rehearsal runs, a full ~40-question quiz shall complete at 15 s per question with 40 clients and no visible lag.
- **E03-REQ-23 — Past-due reveal:** IF a question's window elapsed during the outage, THEN the server shall push its reveal at once. (AD-4)
- **E03-REQ-24 — Reconnect lands back:** WHEN a phone reconnects mid-question, the app shall restore it onto the live question behind the « Reconnexion… ton score est gardé » overlay.

## Invariants & Boundaries

- Binding invariants: `INV-2` (the traffic audit proves the live wire carries only answers and host triggers), and through the restore path `INV-5` (identity and score recovered from the UUID) with E02-REQ-10.
- Must not change: the persistence rules of the contract ([contract.yaml](../../contract.yaml), rules) — the restore reads what stories 1–2 already persist; no new tables.
- A drop-swallowed question scores 0 with no answer row (E03-REQ-09); the game never blocks on a missing player.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E03-REQ-18 | Process killed mid-question, restarted | Game restored from SQLite | Automated test |
| E03-REQ-23 | Window elapsed during the outage | Reveal pushed at once on startup | Automated test |
| E03-REQ-18 | Process killed mid-lobby, restarted | Lobby intact, roster and ready states preserved | Automated test |
| E03-REQ-24 | Phone dropped mid-question, network back | « Reconnexion… ton score est gardé » overlay, then the same question, same score | Manual check |
| E03-REQ-18 | Drop swallows a whole question | Question counts missed — « Pas de réponse — 0 pt » — game continues | Automated test |
| E03-REQ-21 | 40 headless clients, full ~40-question quiz | Completes at 15 s/question, no player-visible lag in answer registration | Automated test (load) |
| E03-REQ-21 | Wednesday rehearsal, 40 real devices | OKR-1 Passable observed | Manual demo (rehearsal) |

Verify: Kill the process during question 7 — the game comes back and a past-due reveal fires immediately; cut a phone's network mid-question — the overlay shows and it lands back on question 7 with its score; run 40 headless clients through a full quiz and capture the wire during a live question — only answers and host triggers cross it.

## References

- parent — _bmad-output/initiative-quizz-livit/tickets/epic-live-game-loop/epic-live-game-loop.md, section Requirements
- design — _bmad-output/initiative-quizz-livit/ux-system-quizz-livit/EXPERIENCE.md#key-flows (Flow 3 — Léa perd le réseau)
- design — _bmad-output/initiative-quizz-livit/ux-system-quizz-livit/EXPERIENCE.md#state-patterns (reconnecting, missed question)
- architecture — _bmad-output/initiative-quizz-livit/arch-spine-quizz-livit/arch-spine-quizz-livit.md (AD-4 restart rule, verification gates, timeline)
- architecture — _bmad-output/initiative-quizz-livit/tickets/epic-live-game-loop/contract.yaml (rules: persistence, restart; inv2_reading)

## Notes

- Decision: 2026-12-07 (at Hugo's delegation) — the 40-client load check runs with headless browser clients before the Wednesday rehearsal; the measured rehearsal itself stays the manual observation the OKR names (spine: no telemetry).
- Assumption: EventSource auto-reconnect plus the `game` snapshot on connect carries the whole drop recovery; no manual retry button (EXPERIENCE reconnect overlay).
- Assumption: SQLite WAL absorbs the 40-client write load without tuning; revisited only if the rehearsal shows otherwise (spine: 40 players is trivial write load).
- Status: 2026-12-07 — built by bmad-build-auto, merged via commit d7b74acead71d64736198888ebc6fe097bc91a20.
