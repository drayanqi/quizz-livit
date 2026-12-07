---
id: 3
type: story
title: "Revenir sans rien retaper"
parent: epic-player-join
covers: [E02-REQ-05, E02-REQ-10, E02-REQ-15]
okrs: [OKR-1]
invariants: [INV-5]
context: [_bmad-output/initiative-quizz-livit/ux-system-quizz-livit/EXPERIENCE.md, _bmad-output/initiative-quizz-livit/ux-system-quizz-livit/DESIGN.md, _bmad-output/initiative-quizz-livit/arch-spine-quizz-livit/arch-spine-quizz-livit.md, _bmad-output/initiative-quizz-livit/tickets/epic-player-join/contract.yaml]
after: [1]
refined: true
hitl: false
risk: low
---

# Revenir sans rien retaper

## Description

A player who reloads or drops reopens the URL: the localStorage UUID restores their name and avatar with nothing retyped and, mid-game, drops them straight back into the current game state. The score side and the reconnect overlay are E03's (E03-REQ-09, E03-REQ-18); this story owns the identity restore underneath them.

## Requirements

- **E02-REQ-05 — Returning UUID restored:** IF a known UUID sits in localStorage when `/play` loads, THEN the app shall restore the player's name and avatar without asking them again. (INV-5)
- **E02-REQ-10 — Mid-game rejoin:** IF a player with a known UUID returns during a live game, THEN the app shall restore them into the current state without retyping. (INV-5)
- **E02-REQ-15 (OKR-1) — Rehearsal join proof:** WHEN the 40-device rehearsal runs, the app shall seat 40 clients joined by the QR URL as ready in the lobby with no player-visible lag.

## Invariants & Boundaries

- Binding invariant: `INV-5` — identity is the localStorage UUID; a rejoin upserts the same participant row, it never duplicates ([contract.yaml](../../contract.yaml), identity.row).
- Accepted loss (forge weak point): changing phone or clearing the browser loses identity and score — one evening, not fixed here.
- Score recovery and the « Reconnexion… ton score est gardé » overlay are exercised in epic-live-game-loop (E03-REQ-18, Flow 3); this story delivers the restore they stand on.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E02-REQ-05 | Reload /play after joining | Join form skipped; same name and avatar shown | Automated test |
| E02-REQ-05 | Return with a known UUID | Nothing retyped, lobby reachable again | Automated test |
| E02-REQ-10 | UUID returns while a lobby game waits | Straight back to the lobby, still the same participant | Automated test |
| E02-REQ-10 | Fresh browser, no UUID | Normal one-pass join, no ghost state | Negative test |
| E02-REQ-15 | 40-device rehearsal | Drops during the run recover without retyping | Manual demo (rehearsal) |

Verify: Join, reload the page — the form is skipped and the same identity is back; rejoin while the lobby waits — nothing retyped, same participant row; wipe localStorage — the normal join returns.

## References

- parent — _bmad-output/initiative-quizz-livit/tickets/epic-player-join/epic-player-join.md, section Requirements
- design — _bmad-output/initiative-quizz-livit/ux-system-quizz-livit/EXPERIENCE.md#key-flows (Flow 1 failure path, Flow 3 — Léa perd le réseau)
- design — _bmad-output/initiative-quizz-livit/ux-system-quizz-livit/EXPERIENCE.md#state-patterns (reconnecting)
- architecture — _bmad-output/initiative-quizz-livit/arch-spine-quizz-livit/arch-spine-quizz-livit.md (AD-3 EventSource reconnect)
- architecture — _bmad-output/initiative-quizz-livit/tickets/epic-player-join/contract.yaml (identity, api: /api/players/me)

## Notes

- Decision: 2026-12-07 (at Hugo's delegation) — the mid-question restore (score kept, missed = 0, reconnect overlay) is verified in E03 S3, where the live game exists; E02-REQ-10's mechanics land here.
- Assumption: one UUID per device browser profile is enough for 40 colleagues on their own phones (no shared devices expected).
- Status: 2026-12-07 — built by bmad-build-auto, merged via commit 91b4ba1fec09f039fb135cfd6b76fedf57b6126c.
