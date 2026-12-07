---
type: initiative
title: "The whole room plays a snappy live quiz from their phones"
okrs: ["OKR-1", "OKR-2"]
sources:
  - "_bmad-output/initiative-quizz-livit/forge-quizz-livit/forge-quizz-livit.md"
  - "_bmad-output/initiative-quizz-livit/forge-quizz-livit/forge-report.html"
companions:
  - "_bmad-output/initiative-quizz-livit/arch-spine-quizz-livit/arch-spine-quizz-livit.md"
  - "_bmad-output/initiative-quizz-livit/ux-system-quizz-livit/ux-system-quizz-livit.md"
  - "_bmad-output/initiative-quizz-livit/ux-system-quizz-livit/EXPERIENCE.md"
  - "_bmad-output/initiative-quizz-livit/ux-system-quizz-livit/DESIGN.md"
risk: high
---

# The whole room plays a snappy live quiz from their phones

## Description

A one-evening, browser-based live quiz for a single corporate event: an admin prepares quizzes (photo if present, the LIVIT logo otherwise; question, 4 choices, one correct) in a password-gated editor; ~40 players scan a QR code, pick a name and avatar, and wait in a fully preloaded lobby; the host runs the quiz from a projected laptop with a 15 s timer and speed-weighted scoring; each player gets a per-question recap at the end. Every product decision comes from the forge session in `sources:`; this initiative turns it into four buildable epics.

## Outcome

Colleagues at the corporate evening play a full ~40-question quiz from their phones with every interaction feeling instant, content prepared unassisted by a non-developer admin.

## OKRs

| ID | Measure | Baseline | Passable | Good | Excellent | How Measured | Owning Children |
| --- | --- | --- | --- | --- | --- | --- | --- |
| OKR-1 | The live quiz feels instant: a player's tap registers with no perceptible delay and the host screen switches states without dead time | Nothing exists | Full ~40-question rehearsal with 40 browser clients and no player-visible lag | Also smooth on venue-average Wi-Fi with phones on the same network | — | Manual observation during a 40-device rehearsal | epic-player-join (2), epic-live-game-loop (3) |
| OKR-2 | The admin prepares the evening's content unassisted | No content tool exists | She creates a ~40-question quiz, photos included, without developer help | — | — | Admin walkthrough demo before the event | epic-admin-editor (1) |

## Capabilities

| ID | Capability / Workstream | Owning Children | OKRs Moved |
| --- | --- | --- | --- |
| CAP-1 | Admin content studio — behind one shared password, the admin creates quizzes and questions (photo displayed large when present, the LIVIT logo otherwise; question text, 4 answer choices, the correct one marked) unassisted | epic-admin-editor (1) | OKR-2 |
| CAP-2 | Player join and ready lobby — scanning the QR code lands on the quiz; the player enters a name, picks a cartoonish avatar, and appears in the lobby as waiting, then ready once their client reports the quiz fully loaded | epic-player-join (2) | OKR-1 |
| CAP-3 | Live game loop — the host runs the quiz live: photo + question projected, 15 s timer, accuracy- and speed-weighted scoring, correct-answer reveal and standings between questions, 40 concurrent players | epic-live-game-loop (3) | OKR-1 |
| CAP-4 | Player recap — after the quiz, each player sees per question whether they were right and at what position they answered | epic-player-recap (4) | — |

## Invariants

- **INV-1 — Lobby preload:** The player app shall load all quiz media and avatars before the player is marked ready.
- **INV-2 — Minimal question traffic:** IF a question is live, THEN the system shall exchange only answer submissions and next-question triggers.
- **INV-3 — Single correct answer:** Every question shall have exactly one correct answer among exactly 4 choices.
- **INV-4 — One game:** The system shall run at most one game at a time.
- **INV-5 — UUID identity:** The player app shall identify players by a UUID stored in localStorage, with no accounts or passwords.
- **INV-6 — French player UI:** Player-facing screens, the projected screen included, shall display only French.
- **INV-7 — Browser only:** The product shall run only in a web browser, responsive, with no native app.

## Done when

- A rehearsal completes a full ~40-question quiz with 40 browser clients joined by QR at 15 s per question and no player-visible lag in answer registration (OKR-1 Passable, INV-2).
- The admin creates a ~40-question quiz with photos in the editor unassisted (OKR-2, CAP-1).
- The lobby shows each player as waiting until their client reports the quiz fully loaded, then as ready (CAP-2, INV-1).
- A player who drops mid-quiz reopens the URL, retypes nothing, recovers avatar and score, and missed questions score 0 (INV-5).
- After the quiz, each player sees their per-question recap with correctness and answer position (CAP-4).

## Boundaries

- Non-goal: nickname moderation — 40 colleagues, one evening, nothing to moderate.
- Non-goal: prize management and music/sound — manual, outside the app.
- Non-goal: multiple simultaneous games.
- Non-goal: player accounts or emails.
- Non-goal: native mobile app — browser only.
- Non-goal: analytics dashboard — measurement is manual observation in rehearsal.
- Touch point: quiz/question data model — produced and owned by epic-admin-editor (1); consumed by epic-player-join (2), epic-live-game-loop (3), epic-player-recap (4).
- Touch point: public hosting and URL — https://livit.venanciohugo.fr, one stable HTTPS URL reachable from the venue QR scan; owner: epic-player-join (2), the first epic that needs it.
- Touch point: cartoonish avatar asset set — sourced once with cleared licensing; owner: epic-player-join (2).

## References

- source — _bmad-output/initiative-quizz-livit/forge-quizz-livit/forge-quizz-livit.md, sections Locked / Rejected / Weak points
- source — _bmad-output/initiative-quizz-livit/forge-quizz-livit/forge-report.html
- architecture — _bmad-output/initiative-quizz-livit/arch-spine-quizz-livit/arch-spine-quizz-livit.md, sections Invariants and decisions, Contract index
- design — _bmad-output/initiative-quizz-livit/ux-system-quizz-livit/ux-system-quizz-livit.md
- design — _bmad-output/initiative-quizz-livit/ux-system-quizz-livit/EXPERIENCE.md
- design — _bmad-output/initiative-quizz-livit/ux-system-quizz-livit/DESIGN.md

## Notes

- Decision: 2026-12-07 — Deploys on Hugo's existing VPS (venanciohugo.fr, 4 GB RAM, Debian) as a sibling Docker Compose stack beside la-chatte-a-dede-2, images built in CI and pulled to the VPS; nothing existing gets taken down. Coexistence constraints (ports 80/443 owned by the existing nginx edge, RAM headroom) go to the architecture spine.
- Decision: 2026-12-07 — Lobby start rule settled with Hugo via the arch-spine: the host may start the game while players are still loading; the host screen warns until all players are ready.
- Assumption: Admin-uploaded photos get a server-side size limit, chosen during epic-admin-editor build, so the lobby preload stays fast.
- Assumption: Avatar assets come from a free-to-use source; licensing cleared before epic-player-join build.
- Decision: 2026-12-07 — Build order set by Hugo: admin editor, player join, live game loop, player recap; it overrides Sofia's risk-first ordering (loop first).
- Decision: 2026-12-07 — Architecture spine (real-time transport, shared quiz/question data model) settled with Winston in a fresh chat before stories are detailed.
- Decision: 2026-12-07 — Forge session moved inside the initiative and cited in `sources:`.
- Decision: 2026-12-07 — Public URL set by Hugo: https://livit.venanciohugo.fr; the existing nginx edge serves the vhost (AD-1 unchanged).
