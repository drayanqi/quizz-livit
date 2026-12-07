---
id: 1
type: story
title: "L'arrivée des joueurs"
parent: epic-player-join
covers: [E02-REQ-01, E02-REQ-02, E02-REQ-03, E02-REQ-04, E02-REQ-06, E02-REQ-07, E02-REQ-08, E02-REQ-09, E02-REQ-11, E02-REQ-15]
okrs: [OKR-1]
invariants: [INV-1, INV-5, INV-6, INV-7]
context: [_bmad-output/initiative-quizz-livit/ux-system-quizz-livit/EXPERIENCE.md, _bmad-output/initiative-quizz-livit/ux-system-quizz-livit/DESIGN.md, _bmad-output/initiative-quizz-livit/arch-spine-quizz-livit/arch-spine-quizz-livit.md, _bmad-output/initiative-quizz-livit/tickets/epic-player-join/contract.yaml, _bmad-output/initiative-quizz-livit/tickets/epic-admin-editor/contract.yaml]
after: []
refined: true
hitl: false
risk: medium
---

# L'arrivée des joueurs

## Description

A player opens the URL, lands directly on `/play`, types a name, taps one of the 12 cartoonish avatars, and sits in the lobby as « En attente… ». The client preloads every question image and all avatars, then reports ready and the lobby flips to « Prêt » — never faked by a timer. Joins and ready changes reach the SSE stream within a second. This story owns the participant table, the join/ready/restore API, the shared SSE transport, the player quiz-preload endpoint and the 12 locally-authored SVG avatars.

## Requirements

- **E02-REQ-01 — Direct landing:** WHEN a player opens the QR target URL, the app shall open `/play` directly on the join screen with no room code to type. (INV-7)
- **E02-REQ-02 — UUID identity:** WHEN the player app first loads on a device, it shall store a UUIDv4 in localStorage and identify the player by it. (INV-5)
- **E02-REQ-03 — Join in one pass:** WHEN the player submits their name and avatar choice, the app shall join them into the lobby in one pass, with no second screen.
- **E02-REQ-04 — Fixed avatar set:** WHEN the join screen opens, the app shall offer exactly the 12 locally-authored cartoonish SVG avatars — no upload, no customization.
- **E02-REQ-06 — Lobby waiting:** WHEN a player has not reported the preload done, the lobby shall show them as « En attente… ».
- **E02-REQ-07 — Lobby preload:** WHEN a player enters the lobby, the client shall load every question image and all 12 avatars before reporting ready. (INV-1)
- **E02-REQ-08 — Ready report:** WHEN the preload completes, the client shall report ready and appear as « Prêt » in the lobby. (INV-1)
- **E02-REQ-09 — Roster broadcast:** WHEN a player joins or turns ready, the server shall push the roster change on the SSE stream within one second.
- **E02-REQ-11 — No open game:** IF a player opens `/play` while no game waits in lobby, THEN the app shall show a French message that no game is open yet.
- **E02-REQ-15 (OKR-1) — Rehearsal join proof:** WHEN the 40-device rehearsal runs, the app shall seat 40 clients joined by the QR URL as ready in the lobby with no player-visible lag.

## Invariants & Boundaries

- Binding invariants: `INV-1` (everything preloads before « Prêt »), `INV-5` (UUIDv4 in localStorage, no accounts), `INV-6` (French-only player UI), `INV-7` (browser only, responsive 360–430px).
- Must not change: the quiz/question data model owned by E01 ([contract.yaml](../../tickets/epic-admin-editor/contract.yaml) of epic-admin-editor) — this story only reads it.
- The player content payload never carries `is_correct` — the correct answer reaches clients only in E03's reveal event.
- Avatar upload or customization is out (epic boundary): a fixed set of 12.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E02-REQ-01 | https://livit.venanciohugo.fr opened (dev: localhost) | /play join screen directly, no room code | Automated test |
| E02-REQ-02 | First load on a clean browser | UUIDv4 present in localStorage and reused after reload | Automated test |
| E02-REQ-03 | Name « Léa » + avatar tap, one submit | Player in the lobby, one pass, no second screen | Automated test |
| E02-REQ-04 | Join screen opened | Exactly the 12 SVG avatars in the picker | Manual check |
| E02-REQ-06 | Player joined, preload not reported | « En attente… » badge, not « Prêt » | Automated test |
| E02-REQ-07 | Lobby entered on a throttled connection | All question images + 12 avatars fetched before the ready call | Automated test |
| E02-REQ-08 | Preload completes | Ready report sent; badge « Prêt » | Automated test |
| E02-REQ-09 | Join then ready observed on the stream | roster event within one second, twice | Automated test |
| E02-REQ-11 | /play with no game in lobby | French no-game message, join refused cleanly | Negative test |
| E02-REQ-15 | 40-device rehearsal | 40 clients joined by URL and seated ready | Manual demo (rehearsal) |

Verify: On a throttled browser, open the URL, join with a name and an avatar in one pass, watch « En attente… » flip to « Prêt » only after every image and avatar has loaded; the roster event lands on the stream within a second; with no game open, /play answers in French.

## References

- parent — _bmad-output/initiative-quizz-livit/tickets/epic-player-join/epic-player-join.md, section Requirements
- design — _bmad-output/initiative-quizz-livit/ux-system-quizz-livit/EXPERIENCE.md#information-architecture
- design — _bmad-output/initiative-quizz-livit/ux-system-quizz-livit/EXPERIENCE.md#component-patterns (avatar picker, ready badge, roster row)
- design — _bmad-output/initiative-quizz-livit/ux-system-quizz-livit/EXPERIENCE.md#key-flows (Flow 1 — Léa rejoint la partie)
- design — _bmad-output/initiative-quizz-livit/ux-system-quizz-livit/DESIGN.md
- architecture — _bmad-output/initiative-quizz-livit/arch-spine-quizz-livit/arch-spine-quizz-livit.md (AD-2, AD-3, AD-4)
- architecture — _bmad-output/initiative-quizz-livit/tickets/epic-player-join/contract.yaml (identity, schema, api, sse_events)

## Notes

- Decision: 2026-12-07 (at Hugo's delegation) — the 12 avatars are locally authored, simple cartoonish SVGs (license-clean by construction) instead of downloaded assets; settles the initiative's avatar-licensing assumption.
- Decision: 2026-12-07 (at Hugo's delegation) — the SSE transport `GET /api/stream` is owned by this story; E03's game events ride the same connection (AD-3: one EventSource per client).
- shortcut: the lobby game row is seeded directly in SQLite for this story's tests; the host flow that creates it for real arrives with E03 — upgrade when E03 S1 lands.
- Note: 2026-12-07 (build) — `GET /api/stream` is unbuffered-friendly by construction: `text/event-stream`, no content-length, headers flushed, `x-accel-buffering: no`, and a 25 s comment ping. The vhost side (`proxy_buffering off;`) stays with S2's E02-REQ-14.
- Status: 2026-12-07 — built by bmad-build-auto, merged via commit 97a0709.
