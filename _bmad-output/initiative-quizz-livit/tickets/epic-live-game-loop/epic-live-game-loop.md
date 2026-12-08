---
type: epic
title: "Live game loop"
parent: "initiative-quizz-livit"
covers: ["CAP-3"]
okrs: ["OKR-1"]
invariants: ["INV-2", "INV-3", "INV-4", "INV-6", "INV-7"]
sources:
  - "_bmad-output/initiative-quizz-livit/forge-quizz-livit/forge-quizz-livit.md"
companions:
  - "_bmad-output/initiative-quizz-livit/tickets/epic-live-game-loop/contract.yaml"
  - "_bmad-output/initiative-quizz-livit/arch-spine-quizz-livit/arch-spine-quizz-livit.md"
  - "_bmad-output/initiative-quizz-livit/ux-system-quizz-livit/ux-system-quizz-livit.md"
  - "_bmad-output/initiative-quizz-livit/ux-system-quizz-livit/EXPERIENCE.md"
  - "_bmad-output/initiative-quizz-livit/ux-system-quizz-livit/DESIGN.md"
after: ["epic-player-join"]
refined: true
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
| OKR-1 | The live quiz feels instant: a player's tap registers with no perceptible delay and the host screen switches states without dead time | Nothing exists | Full ~40-question rehearsal with 40 browser clients and no player-visible lag | Also smooth on venue-average Wi-Fi with phones on the same network | — | Manual observation during a 40-device rehearsal | S1, S2, S3 |

## Invariants

- **INV-2 — Minimal question traffic:** IF a question is live, THEN the system shall exchange only answer submissions and next-question triggers.
- **INV-3 — Single correct answer:** Every question shall have exactly one correct answer among exactly 4 choices.
- **INV-4 — One game:** The system shall run at most one game at a time.
- **INV-6 — French player UI:** Player-facing screens, the projected screen included, shall display only French.
- **INV-7 — Browser only:** The product shall run only in a web browser, responsive, with no native app.

## Requirements

- **E03-REQ-01 — Host setup:** WHEN the host opens `/host` and picks a quiz, the app shall show the giant QR of `https://livit.venanciohugo.fr` and the live lobby roster. (INV-6)
- **E03-REQ-02 — One game:** WHEN the host creates a game, the server shall create the single game and refuse any second game. (INV-4)
- **E03-REQ-03 — Start with stragglers:** WHEN the host presses « Lancer » with players still loading, the host screen shall warn with the not-ready count, then start on confirm.
- **E03-REQ-04 — Projected question:** WHEN a question opens, the host screen shall show the photo large — LIVIT logo if none — the text and the four tiles. (INV-6)
- **E03-REQ-05 — 15-second window:** WHEN a question opens, the server shall set a 15 000 ms window that host and phones count down locally, last 5 s in Orange.
- **E03-REQ-06 — Phone live view:** WHEN a question opens, each phone shall render the preloaded question and its four tiles without any network fetch. (INV-2)
- **E03-REQ-07 — Answer submission:** WHEN a player taps a tile, the client shall lock it instantly with « Réponse enregistrée » (optimistic, no confirm dialog) and POST the answer once.
- **E03-REQ-08 — One answer per player:** IF a second answer arrives from the same player for the live question, THEN the server shall refuse it — the first stands.
- **E03-REQ-09 — Late answer refused:** IF an answer arrives after the question closed, THEN the server shall refuse it and count it missed — « Pas de réponse — 0 pt ».
- **E03-REQ-10 — Speed-weighted scoring:** WHEN the reveal computes, a correct answer shall earn 500 + round(500 × remaining_ms / 15 000) points and a wrong or missing one 0.
- **E03-REQ-11 — Reveal:** WHEN the 15 000 ms window ends or every joined player has answered, the server shall push the reveal with the single correct choice (INV-3).
- **E03-REQ-12 — Personal result:** WHEN the reveal arrives, each phone shall show right or wrong, points and position — « 2e — 912 pts » — or « Pas de réponse — 0 pt ».
- **E03-REQ-13 — Answer count:** WHILE a question is live, the server shall push the answered count as it grows, on the stream opened at join.
- **E03-REQ-14 — Standings:** WHEN the host advances from a reveal, the server shall push the full standings for the host screen to display.
- **E03-REQ-15 — Chain to next:** WHEN the host advances from the standings (`Space`/`→`), the app shall open the next question from the trigger the client sends.
- **E03-REQ-16 — Live traffic limit:** WHILE a question is live, the only client-initiated requests shall be answer submissions and host advance triggers. (INV-2)
- **E03-REQ-17 — Answers persisted:** WHEN the server records an answer, it shall persist it in SQLite with question, choice, time and points before the reveal. (AD-4)
- **E03-REQ-18 — Restart keeps the game:** IF the app process restarts mid-game, THEN the server shall restore the game state from SQLite. (AD-4)
- **E03-REQ-19 — Host token:** [SUPERSEDED 2026-12-08 by E03-REQ-26 — the admin session replaced the per-game token.]
- **E03-REQ-20 — Podium:** WHEN the last standings pass, the server shall push the podium: top 3 in Gold on stage, each phone its rank and recap CTA.
- **E03-REQ-21 (OKR-1) — Rehearsal proof:** WHEN the 40-device rehearsal runs, a full ~40-question quiz shall complete at 15 s per question with 40 clients and no visible lag.
- **E03-REQ-22 — Empty quiz refused:** IF the picked quiz holds no question, THEN the server shall refuse the game creation with a French message.
- **E03-REQ-23 — Past-due reveal:** [SUPERSEDED 2026-12-08 by E03-REQ-27 — the restore re-arms a full window instead of pushing a stale reveal.]
- **E03-REQ-24 — Reconnect lands back:** WHEN a phone reconnects mid-question, the app shall restore it onto the live question behind the « Reconnexion… ton score est gardé » overlay.
- **E03-REQ-25 — Stop the game (Hugo, 2026-12-08):** WHEN the admin presses « Arrêter la partie » and confirms, the server shall end the game where it stands — podium push to every phone (rank + recap CTA) — and a new game may be created at once. (INV-4)
- **E03-REQ-26 — Admin is the host (Hugo, 2026-12-08):** WHERE a client calls a `/api/host` route or opens the host stream (`role=host`), the server shall refuse any call that misses the admin session; a logged-out `/host` shows the admin gate. [Supersedes E03-REQ-19 and the watch-only host screen.]
- **E03-REQ-27 — The server owns the clock (Hugo, 2026-12-08):** WHEN a question opens, the server shall arm the reveal on the persisted deadline itself — the host screen's auto-advance stays the visible path, the timer is the fallback no dead client can take away — and the reveal shall be idempotent across its triggers (host advance, all-answered, timer, restore). IF the process restarts with a question still open, THEN the question shall resume from 0 (a full fresh window, the timer re-armed with it); only a question every seat already answered reveals at once. (AD-4)
- **E03-REQ-28 — Countdown resync (Hugo, 2026-12-08):** WHEN a phone (re)connects during an open question, the server shall replay the window (`question_open`) so its countdown re-arms from the persisted deadline.

## Story Coverage Matrix

| Story | Chunky Vertical Slice | Requirements Covered | Binding Invariants | OKRs Moved |
| --- | --- | --- | --- | --- |
| **S1 — Lancer et dérouler la soirée** | The host drives setup → start (warning rule) → questions projected → reveal → standings → podium; phones follow the stream | E03-REQ-01..06, E03-REQ-11, E03-REQ-14..16, E03-REQ-20..22, E03-REQ-25, E03-REQ-26 | INV-2, INV-3, INV-4, INV-6 | OKR-1 |
| **S2 — Répondre, scorer, révéler** | Taps lock and POST once; the server scores 500–1000 by speed, persists, and reveals each phone its result | E03-REQ-07..10, E03-REQ-12, E03-REQ-13, E03-REQ-17, E03-REQ-21 | INV-2, INV-3 | OKR-1 |
| **S3 — Quarante joueurs, zéro rupture** | Restart restores from SQLite, drops reconnect behind the overlay, 40 clients play clean, INV-2 audited | E03-REQ-18, E03-REQ-21, E03-REQ-23, E03-REQ-24, E03-REQ-27, E03-REQ-28 | INV-2 | OKR-1 |
| **S1 + S2 + S3** | Rehearsal proof — the demo needs all three | E03-REQ-21 | — | OKR-1 |

Split note: the done-when « a rejoined player's missed questions score 0 » spans S2 (E03-REQ-09: late = missed) and S3 (E03-REQ-18/23/24: restore, past-due reveal, reconnect overlay); the identity side of the rejoin is E02-REQ-10.

## Done when

- A rehearsal completes a full ~40-question quiz at 15 s per question with 40 browser clients, with no player-visible lag in answer registration (OKR-1 Passable).
- During a live question, the network carries only answer submissions and next-question triggers (INV-2).
- Correct-answer reveal and standings display between questions; the host chains to the next question.
- Per-player answers and answer positions are recorded for every played question; a rejoined player's missed questions score 0.
- A second game cannot start while one runs (INV-4).

## Boundaries

- Non-goal: host accounts — the admin session is the host (E03-REQ-26); no separate host login.
- Touch point: quiz/question data model — consumed; owner: epic-admin-editor.
- Touch point: player identities and ready state — consumed; owner: epic-player-join.
- Touch point: recorded answers and answer positions — produced and owned by this epic; consumed by epic-player-recap.

## References

- parent — _bmad-output/initiative-quizz-livit/initiative-quizz-livit.md, section Capabilities
- contract — _bmad-output/initiative-quizz-livit/tickets/epic-live-game-loop/contract.yaml
- architecture — _bmad-output/initiative-quizz-livit/arch-spine-quizz-livit/arch-spine-quizz-livit.md, sections AD-3, AD-4, Consistency conventions
- design — _bmad-output/initiative-quizz-livit/ux-system-quizz-livit/EXPERIENCE.md, sections Component Patterns, Key Flows
- design — _bmad-output/initiative-quizz-livit/ux-system-quizz-livit/DESIGN.md
- source — _bmad-output/initiative-quizz-livit/forge-quizz-livit/forge-quizz-livit.md, Locked (game loop, preload principle)

## Notes

- Decision: 2026-12-08 (Hugo) — resilience hardening after the prod incident (a dropped player froze the question, the host tab died with the session and could not take the control back): the server owns the clock (E03-REQ-27 — armed reveal, idempotent, restart resumes the question from 0), phones get their countdown back on (re)connect (E03-REQ-28), and the host picker never dead-ends (409 GAME_ALREADY_OPEN shows the running game; a failed load offers « Réessayer »). REQ-23's past-due push is superseded. Deploys of the admin-is-host settlement (REQ-25/26) were still pending when the incident happened — the prod fix is to ship them together.
- Decision: 2026-12-08 (Hugo) — the host is the admin, full stop: `/host` and the host stream sit behind the admin session (E03-REQ-26), the per-game host token is gone (E03-REQ-19 superseded — a watch-only player screen no longer exists), and the admin can stop a running game from the host screen (E03-REQ-25); stopping ends the game with podium semantics (phones land on rank + recap) and reopens game creation. Supersedes the 2026-12-07 watch-only settlement below.
- Question settled 2026-12-07 (at Hugo's delegation): « How is the host screen protected against a player opening the host URL? » — the host screen stays open (E01's boundary keeps host routes open, no password gate); every mutating host call carries the per-game host token issued at game creation (E03-REQ-19) — a player who opens /host can watch but cannot start or advance anything. [Superseded 2026-12-08, see above.]
- Decision: 2026-12-07 — the architecture spine (AD-3 push over SSE + POST, AD-4 SQLite) settled real-time transport, timing authority and scoring; the spine's deferred constants (answer payload shape, scoring timing) landed in [contract.yaml](contract.yaml). (Was: waits on Winston's spine.)
- Decision: 2026-12-07 (at Hugo's delegation) — epic refined headless; no prd-epic needed: the forge, the UX system and the spine settle every product and UX question for this epic. Contracts land in [contract.yaml](contract.yaml) (E01 precedent).
- Decision: 2026-12-07 (at Hugo's delegation) — scoring constants: correct = 500 + round(500 × remaining/15 000), i.e. 500–1 000 points; wrong or missing = 0; position = arrival order (1 = fastest). See contract rules.
- Decision: 2026-12-07 (at Hugo's delegation) — INV-2 reading: during a live question the only client-initiated requests are answer submissions and host triggers; the answer_count tick and all state changes ride the SSE stream opened at join (keeps EXPERIENCE's ticking count without polling).
- Decision: 2026-12-07 (at Hugo's delegation) — reveal fires when the window ends OR every joined player has answered (kills the dead wait after the 40th tap; the 15 s window stays the ceiling).
- Decision: 2026-12-07 (at Hugo's delegation) — settles E01's forwarded open question: a quiz with no question cannot host a game (creation refused).
- Assumption: story split — S1 the stage, S2 the paddle, S3 the room at 40; the 40-client load check runs headless before the Wednesday rehearsal, which stays the manual OKR-1 measurement.
