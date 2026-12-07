---
type: epic
title: "Player join and ready lobby"
parent: "initiative-quizz-livit"
covers: ["CAP-2"]
okrs: ["OKR-1"]
invariants: ["INV-1", "INV-5", "INV-6", "INV-7"]
sources:
  - "_bmad-output/initiative-quizz-livit/forge-quizz-livit/forge-quizz-livit.md"
companions: []
after: ["epic-admin-editor"]
refined: false
risk: medium
---

# Player join and ready lobby

## Description

A player scans the QR code, lands directly on the quiz (no room code to type), enters a name, picks one of ~a dozen cartoonish avatars, and waits in the lobby. The lobby lists every joined player as waiting; each client reports when the quiz is fully loaded and the server marks that player ready. A player who drops mid-quiz reopens the URL and retypes nothing — the localStorage UUID recovers avatar and score.

## Outcome

Any player joins in seconds and sits in a fully preloaded lobby, so the game starts with zero loading dead time (OKR-1).

## OKRs

| ID | Measure | Baseline | Passable | Good | Excellent | How Measured | Owning Stories |
| --- | --- | --- | --- | --- | --- | --- | --- |
| OKR-1 | The live quiz feels instant: a player's tap registers with no perceptible delay and the host screen switches states without dead time | Nothing exists | Full ~40-question rehearsal with 40 browser clients and no player-visible lag | Also smooth on venue-average Wi-Fi with phones on the same network | — | Manual observation during a 40-device rehearsal | S-TBD |

## Invariants

- **INV-1 — Lobby preload:** The player app shall load all quiz media and avatars before the player is marked ready.
- **INV-5 — UUID identity:** The player app shall identify players by a UUID stored in localStorage, with no accounts or passwords.
- **INV-6 — French player UI:** Player-facing screens, the projected screen included, shall display only French.
- **INV-7 — Browser only:** The product shall run only in a web browser, responsive, with no native app.

## Done when

- Scanning the QR code opens the quiz directly; name and avatar onboarding completes in one pass.
- The lobby shows each player as waiting until their client reports the quiz fully loaded, then as ready (INV-1).
- A mid-quiz dropper reopens the URL, retypes nothing, recovers avatar and score; missed questions score 0 (INV-5).
- All quiz media and avatars are loaded before any player is marked ready, on a venue-average connection.

## Boundaries

- Non-goal: accounts, passwords, emails.
- Non-goal: avatar upload or customization — a fixed set of ~a dozen provided avatars.
- Touch point: quiz/question data model — consumed; owner: epic-admin-editor.
- Touch point: avatar asset set — this epic sources it with cleared licensing.

## References

- parent — _bmad-output/initiative-quizz-livit/initiative-quizz-livit.md, section Capabilities
- source — _bmad-output/initiative-quizz-livit/forge-quizz-livit/forge-quizz-livit.md, Locked (QR, onboarding, rejoin)

## Notes

- Assumption: avatar assets come from a free-to-use source; licensing cleared before build.
- Assumption: localStorage identity loses the player's identity and score on phone change or browser reset — accepted for one evening (forge weak point).
