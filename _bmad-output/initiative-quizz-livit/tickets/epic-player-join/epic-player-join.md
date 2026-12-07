---
type: epic
title: "Player join and ready lobby"
parent: "initiative-quizz-livit"
covers: ["CAP-2"]
okrs: ["OKR-1"]
invariants: ["INV-1", "INV-5", "INV-6", "INV-7"]
sources:
  - "_bmad-output/initiative-quizz-livit/forge-quizz-livit/forge-quizz-livit.md"
companions:
  - "_bmad-output/initiative-quizz-livit/tickets/epic-player-join/contract.yaml"
  - "_bmad-output/initiative-quizz-livit/arch-spine-quizz-livit/arch-spine-quizz-livit.md"
  - "_bmad-output/initiative-quizz-livit/ux-system-quizz-livit/ux-system-quizz-livit.md"
  - "_bmad-output/initiative-quizz-livit/ux-system-quizz-livit/EXPERIENCE.md"
  - "_bmad-output/initiative-quizz-livit/ux-system-quizz-livit/DESIGN.md"
after: ["epic-admin-editor"]
refined: true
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
| OKR-1 | The live quiz feels instant: a player's tap registers with no perceptible delay and the host screen switches states without dead time | Nothing exists | Full ~40-question rehearsal with 40 browser clients and no player-visible lag | Also smooth on venue-average Wi-Fi with phones on the same network | — | Manual observation during a 40-device rehearsal | S1, S2, S3 |

## Invariants

- **INV-1 — Lobby preload:** The player app shall load all quiz media and avatars before the player is marked ready.
- **INV-5 — UUID identity:** The player app shall identify players by a UUID stored in localStorage, with no accounts or passwords.
- **INV-6 — French player UI:** Player-facing screens, the projected screen included, shall display only French.
- **INV-7 — Browser only:** The product shall run only in a web browser, responsive, with no native app.

## Requirements

- **E02-REQ-01 — Direct landing:** WHEN a player opens the QR target URL, the app shall open `/play` directly on the join screen with no room code to type. (INV-7)
- **E02-REQ-02 — UUID identity:** WHEN the player app first loads on a device, it shall store a UUIDv4 in localStorage and identify the player by it. (INV-5)
- **E02-REQ-03 — Join in one pass:** WHEN the player submits their name and avatar choice, the app shall join them into the lobby in one pass, with no second screen.
- **E02-REQ-04 — Fixed avatar set:** WHEN the join screen opens, the app shall offer exactly the 12 locally-authored cartoonish SVG avatars — no upload, no customization.
- **E02-REQ-05 — Returning UUID restored:** IF a known UUID sits in localStorage when `/play` loads, THEN the app shall restore the player's name and avatar without asking them again. (INV-5)
- **E02-REQ-06 — Lobby waiting:** WHEN a player has not reported the preload done, the lobby shall show them as « En attente… ».
- **E02-REQ-07 — Lobby preload:** WHEN a player enters the lobby, the client shall load every question image and all 12 avatars before reporting ready. (INV-1)
- **E02-REQ-08 — Ready report:** WHEN the preload completes, the client shall report ready and appear as « Prêt » in the lobby. (INV-1)
- **E02-REQ-09 — Roster broadcast:** WHEN a player joins or turns ready, the server shall push the roster change on the SSE stream within one second.
- **E02-REQ-10 — Mid-game rejoin:** IF a player with a known UUID returns during a live game, THEN the app shall restore them into the current state without retyping. (INV-5)
- **E02-REQ-11 — No open game:** IF a player opens `/play` while no game waits in lobby, THEN the app shall show a French message that no game is open yet.
- **E02-REQ-12 — DNS record:** WHEN the public URL is wired, the DNS shall carry an A record `livit.venanciohugo.fr` → `179.237.99.47`.
- **E02-REQ-13 — HTTPS vhost:** WHEN the vhost is live, nginx shall serve `livit.venanciohugo.fr` on 443 and proxy to `http://127.0.0.1:3210`, with a certbot-issued certificate renewed by the existing hook.
- **E02-REQ-14 — SSE unbuffered:** WHERE the vhost proxies the SSE route, nginx shall set `proxy_buffering off;`. (AD-3)
- **E02-REQ-15 (OKR-1) — Rehearsal join proof:** WHEN the 40-device rehearsal runs, the app shall seat 40 clients joined by the QR URL as ready in the lobby with no player-visible lag.

## Story Coverage Matrix

| Story | Chunky Vertical Slice | Requirements Covered | Binding Invariants | OKRs Moved |
| --- | --- | --- | --- | --- |
| **S1 — L'arrivée des joueurs** | A player lands on /play, joins with name + avatar in one pass, and sits ready in the fully preloaded lobby | E02-REQ-01..04, E02-REQ-06..09, E02-REQ-11, E02-REQ-15 | INV-1, INV-5, INV-6, INV-7 | OKR-1 |
| **S2 — L'adresse du soir** | The public URL goes live — DNS, nginx vhost with unbuffered SSE, certbot certificate (partially manual) | E02-REQ-12..14, E02-REQ-15 | — | OKR-1 |
| **S3 — Revenir sans rien retaper** | A reloader or dropper reopens the URL and is restored from the localStorage UUID, nothing retyped | E02-REQ-05, E02-REQ-10, E02-REQ-15 | INV-5 | OKR-1 |
| **S1 + S2 + S3** | Rehearsal join proof — the demo needs all three | E02-REQ-15 | — | OKR-1 |

Split note: the done-when « a mid-quiz dropper recovers avatar and score; missed questions score 0 » spans two epics — identity restore is E02-REQ-05/10 here; score kept, missed = 0 and the reconnect overlay are E03-REQ-09/18.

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
- contract — _bmad-output/initiative-quizz-livit/tickets/epic-player-join/contract.yaml
- architecture — _bmad-output/initiative-quizz-livit/arch-spine-quizz-livit/arch-spine-quizz-livit.md, sections AD-1, AD-3, AD-4, Contract index
- design — _bmad-output/initiative-quizz-livit/ux-system-quizz-livit/EXPERIENCE.md, sections Information Architecture, Key Flows
- design — _bmad-output/initiative-quizz-livit/ux-system-quizz-livit/DESIGN.md
- source — _bmad-output/initiative-quizz-livit/forge-quizz-livit/forge-quizz-livit.md, Locked (QR, onboarding, rejoin)
- ops — deploy/SECRETS.md, section « Public URL — livit.venanciohugo.fr »

## Notes

- Assumption: avatar assets come from a free-to-use source; licensing cleared before build. → **Settled 2026-12-07 (at Hugo's delegation):** the 12 avatars are locally authored, simple cartoonish SVGs — license-clean by construction, nothing downloaded.
- Assumption: localStorage identity loses the player's identity and score on phone change or browser reset — accepted for one evening (forge weak point).
- Decision: 2026-12-07 (at Hugo's delegation) — epic refined headless; no prd-epic needed: the forge, the UX system and the architecture spine settle every product and UX question for this epic. The epic's contracts land in [contract.yaml](contract.yaml) (E01 precedent: Hugo skipped E01's arch-epic and the Sally handoff).
- Decision: 2026-12-07 (at Hugo's delegation) — the `game` table starts minimal in this epic (id, quiz_id, status, created_at) so joins have something to join; epic-live-game-loop extends and drives it (both contracts carry the seam).
- Decision: 2026-12-07 (at Hugo's delegation) — INV-1 ready report: preload covers the SPA shell, the 12 avatars and every question image; a failed image is retried once so one bad asset cannot deadlock the lobby (the host can still start per the start rule).
- Decision: 2026-12-07 (at Hugo's delegation) — INV-2 reading shared with E03: during a live question the only client-initiated requests are answer submissions and host triggers; everything else rides the SSE stream opened here at join.
- Assumption: the QR image itself is rendered by E03's host setup; this epic delivers the URL it encodes (verified by opening /play directly).
- Assumption: story split — S1 join journey, S2 public URL (hitl for the DNS step only), S3 identity restore; the URL story precedes the restore story so the venue-realistic verify of S3 runs over HTTPS.
