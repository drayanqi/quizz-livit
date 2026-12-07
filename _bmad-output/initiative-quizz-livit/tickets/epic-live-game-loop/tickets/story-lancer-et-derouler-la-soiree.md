---
id: 1
type: story
title: "Lancer et dérouler la soirée"
parent: epic-live-game-loop
covers: [E03-REQ-01, E03-REQ-02, E03-REQ-03, E03-REQ-04, E03-REQ-05, E03-REQ-06, E03-REQ-11, E03-REQ-14, E03-REQ-15, E03-REQ-16, E03-REQ-19, E03-REQ-20, E03-REQ-21, E03-REQ-22]
okrs: [OKR-1]
invariants: [INV-2, INV-3, INV-4, INV-6]
context: [_bmad-output/initiative-quizz-livit/ux-system-quizz-livit/EXPERIENCE.md, _bmad-output/initiative-quizz-livit/ux-system-quizz-livit/DESIGN.md, _bmad-output/initiative-quizz-livit/arch-spine-quizz-livit/arch-spine-quizz-livit.md, _bmad-output/initiative-quizz-livit/tickets/epic-live-game-loop/contract.yaml, _bmad-output/initiative-quizz-livit/tickets/epic-player-join/contract.yaml]
after: []
refined: true
hitl: false
risk: high
---

# Lancer et dérouler la soirée

## Description

The host opens `/host`, picks the quiz, shows the giant QR and the roster filling live, starts past stragglers behind the warning, then drives question → reveal → standings → next question → podium with `Space`/`→`. The projected screen shows the photo (or LIVIT logo) large, the 15 s timer, the standings and the podium; phones render what the stream pushes — no per-question fetches. This story owns the game state machine, the SSE game event vocabulary and the host endpoints (game, start, advance + host token).

## Requirements

- **E03-REQ-01 — Host setup:** WHEN the host opens `/host` and picks a quiz, the app shall show the giant QR of `https://livit.venanciohugo.fr` and the live lobby roster. (INV-6)
- **E03-REQ-02 — One game:** WHEN the host creates a game, the server shall create the single game, return a host token once and refuse any second game. (INV-4)
- **E03-REQ-03 — Start with stragglers:** WHEN the host presses « Lancer » with players still loading, the host screen shall warn with the not-ready count, then start on confirm.
- **E03-REQ-04 — Projected question:** WHEN a question opens, the host screen shall show the photo large — LIVIT logo if none — the text and the four tiles. (INV-6)
- **E03-REQ-05 — 15-second window:** WHEN a question opens, the server shall set a 15 000 ms window that host and phones count down locally, last 5 s in Orange.
- **E03-REQ-06 — Phone live view:** WHEN a question opens, each phone shall render the preloaded question and its four tiles without any network fetch. (INV-2)
- **E03-REQ-11 — Reveal:** WHEN the 15 000 ms window ends or every joined player has answered, the server shall push the reveal with the single correct choice (INV-3).
- **E03-REQ-14 — Standings:** WHEN the host advances from a reveal, the server shall push the full standings for the host screen to display.
- **E03-REQ-15 — Chain to next:** WHEN the host advances from the standings (`Space`/`→`), the app shall open the next question from the trigger the client sends.
- **E03-REQ-16 — Live traffic limit:** WHILE a question is live, the only client-initiated requests shall be answer submissions and host advance triggers. (INV-2)
- **E03-REQ-19 — Host token:** WHERE a host call mutates the game, the server shall refuse any call that misses the per-game host token.
- **E03-REQ-20 — Podium:** WHEN the last standings pass, the server shall push the podium: top 3 in Gold on stage, each phone its rank and recap CTA.
- **E03-REQ-21 (OKR-1) — Rehearsal proof:** WHEN the 40-device rehearsal runs, a full ~40-question quiz shall complete at 15 s per question with 40 clients and no visible lag.
- **E03-REQ-22 — Empty quiz refused:** IF the picked quiz holds no question, THEN the server shall refuse the game creation with a French message.

## Invariants & Boundaries

- Binding invariants: `INV-2` (minimal question traffic — client-initiated requests limited to answers and host triggers), `INV-3` (the reveal marks the single correct choice among 4, as stored by E01), `INV-4` (one game), `INV-6` (French host UI — the projected screen included).
- Must not change: the quiz/question data model (E01) and the join/identity contract (E02) — this story consumes both ([contract.yaml](../../contract.yaml)).
- The host screen is not password-gated (E01's boundary keeps host routes open): protection is the per-game host token on mutating calls (E03-REQ-19) — settled at Hugo's delegation, see Notes.
- Recorded answers and positions produced here are consumed by epic-player-recap — payload owned by this contract, read shape by E04's.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E03-REQ-01 | /host opened, quiz picked | Giant QR, live roster, « Lancer » enabled | Manual check |
| E03-REQ-02 | Second game creation while one waits | Refused with the JSON error envelope | Negative test |
| E03-REQ-22 | Quiz with 0 questions picked | Game creation refused, French message | Negative test |
| E03-REQ-03 | « Lancer » at 38/40 ready | Warning with the count, start on confirm, no block | Manual check |
| E03-REQ-04 | Question with and without photo | Photo large / LIVIT logo, text, 4 tiles with shapes | Manual check |
| E03-REQ-05 | Question opened | 15 s countdown on stage and phones, last 5 s Orange, no per-second traffic | Automated test |
| E03-REQ-06 | Question opened on a phone | Rendered from preload — zero new fetches | Automated test |
| E03-REQ-11 | Window ends (or all answered) | Reveal pushed with the single correct choice | Automated test |
| E03-REQ-14 | Advance from a reveal | Standings pushed and displayed | Automated test |
| E03-REQ-15 | `Space` on the standings | Next question opens; after the last, podium | Manual check |
| E03-REQ-16 | Traffic capture during a live question | Only answer POSTs and host triggers leave the clients | Automated test |
| E03-REQ-19 | Host call without the token | Refused | Negative test |
| E03-REQ-20 | Last standings passed | Podium: top 3 Gold on stage, per-phone rank pushed | Manual check |
| E03-REQ-21 | 40-device rehearsal | Full quiz, 15 s/question, no player-visible lag | Manual demo (rehearsal) |

Verify: Run a 3-question quiz end to end — start past stragglers behind the warning, watch each question open on stage and phones with zero fetches, the reveal flow by itself at 15 s, `Space` chain standings → next question → podium; a second game is refused; a host call without the token is refused; a capture during a live question shows only answers and triggers on the wire.

## References

- parent — _bmad-output/initiative-quizz-livit/tickets/epic-live-game-loop/epic-live-game-loop.md, section Requirements
- design — _bmad-output/initiative-quizz-livit/ux-system-quizz-livit/EXPERIENCE.md#information-architecture
- design — _bmad-output/initiative-quizz-livit/ux-system-quizz-livit/EXPERIENCE.md#state-patterns
- design — _bmad-output/initiative-quizz-livit/ux-system-quizz-livit/EXPERIENCE.md#key-flows (Flow 5 — Le host anime la soirée)
- design — _bmad-output/initiative-quizz-livit/ux-system-quizz-livit/DESIGN.md
- architecture — _bmad-output/initiative-quizz-livit/arch-spine-quizz-livit/arch-spine-quizz-livit.md (AD-3, AD-4, lobby start rule)
- architecture — _bmad-output/initiative-quizz-livit/tickets/epic-live-game-loop/contract.yaml (schema, post_endpoints, sse_events)

## Notes

- Decision: 2026-12-07 (at Hugo's delegation) — the host screen stays open (no password gate, per E01's boundary that host routes stay open); mutating host calls carry the per-game host token instead. Settles the epic's open question « How is the host screen protected against a player opening the host URL? »: a player who opens /host can watch, but every start/advance call without the token is refused.
- Decision: 2026-12-07 (at Hugo's delegation) — settles E01's forwarded open question: a quiz with no question cannot host a game (creation refused with a French message).
- Decision: 2026-12-07 (at Hugo's delegation) — reveal fires when the window ends OR every joined player has answered: kills the dead wait after the 40th tap (spine's no-dead-time goal) without touching the locked 15 s window.
- Status: 2026-12-07 — built by bmad-build-auto, merged via commit 1c2e577.
