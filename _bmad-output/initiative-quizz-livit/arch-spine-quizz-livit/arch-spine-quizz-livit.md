---
title: "quizz-livit Architecture Spine"
template: arch-spine
status: final
created: 2026-12-07
updated: 2026-12-07
sources:
  - _bmad-output/initiative-quizz-livit/initiative-quizz-livit.md
  - _bmad-output/initiative-quizz-livit/forge-quizz-livit/forge-quizz-livit.md
---

# quizz-livit Architecture Spine

## Table of Contents

- [Context and inherited invariants](#context-and-inherited-invariants) — OKRs, INV-1..7, deployment decision, box numbers
- [Coupling radar](#coupling-radar) — cross-epic touch points and shared rails
- [Design paradigm and boundaries](#design-paradigm-and-boundaries) — surfaces, process topology, entity ownership
- [Invariants and decisions](#invariants-and-decisions) — AD-1..4
- [Consistency conventions](#consistency-conventions) — naming, formats, cross-cutting rules
- [Stack](#stack) — verified versions, pinned 2026-12-07
- [Structural seed and operations](#structural-seed-and-operations) — VPS envelope, timeline, scaffold, ERD
- [Contract index](#contract-index) — cross-epic contracts and owners
- [Capability map](#capability-map) — E01..E04 to modules and ADs
- [Explicitly deferred decisions](#explicitly-deferred-decisions)
- [Assumptions](#assumptions)

## Context and inherited invariants

Stakes: internal, one evening. Build substrate for the [initiative ticket](../initiative-quizz-livit.md) — "the whole room plays a snappy live quiz from their phones". Product decisions come from the [forge session](../forge-quizz-livit/forge-quizz-livit.md); no parent enterprise spine exists.

- **OKR-1 — Feels instant:** player taps register with no perceptible delay; Passable = full ~40-question rehearsal, 40 browser clients, no player-visible lag; Good = also smooth on venue-average Wi-Fi, phones on the venue network.
- **OKR-2 — Admin unassisted:** a non-developer admin creates a ~40-question quiz, photos included, with no developer help.
- **INV-1 — Lobby preload:** all quiz media and avatars load before the player is marked ready.
- **INV-2 — Minimal question traffic:** while a question is live, the system exchanges only answer submissions and next-question triggers.
- **INV-3 — Single correct answer:** exactly one correct answer among exactly 4 choices per question.
- **INV-4 — One game:** at most one game at a time.
- **INV-5 — UUID identity:** players identified by a UUID in localStorage; no accounts, no passwords.
- **INV-6 — French player UI:** player-facing screens, projected screen included, display only French.
- **INV-7 — Browser only:** web browser, responsive, no native app.
- Shared nouns: quiz, question, choice, player, game, answer.
- Build order (Hugo): epic-admin-editor → epic-player-join → epic-live-game-loop → epic-player-recap.

Deployment (pre-settled, ticket notes): Hugo's existing VPS (venanciohugo.fr, Debian) as a sibling Docker Compose stack beside `la-chatte-a-dede-2`; images built in CI (GHCR) and pulled to the VPS; the existing nginx edge keeps ports 80/443. Box numbers (2026-12-07): 2 vCPU, 3.8 GB RAM — 3.4 GB free with the box empty, ~1.5 GB if la-chatte-a-dede-2 runs again — 2 GB swap, 43 GB disk free.

## Coupling radar

Cross-epic signals from the initiative ticket and memlog, recorded without designing single-epic detail:

| Signal | Touches | Note |
| --- | --- | --- |
| Quiz/question data model | all four epics | produced and owned by E01; consumed by E02–E04 — the spine's core contract |
| Public hosting and stable HTTPS URL | E02 first consumer | QR code must land directly on the quiz; nginx edge coexistence |
| Cartoonish avatar asset set | E02 | sourced once, cleared licensing, preloaded per INV-1 |
| Player identity + drop recovery | E02, E03, E04 | localStorage UUID recovers avatar and score; missed questions score 0 |
| Admin password gate | E01 | single shared password, no accounts |
| Live game state broadcast | E03 | host screen is source of truth; phones follow (AD-3) |
| Photo size limit (server-side) | E01, E02 | an oversized photo kills the INV-1 preload promise; [ASSUMPTION per ticket: limit chosen during E01 build] |

## Design paradigm and boundaries

One TypeScript package, one process, three browser surfaces (AD-2, AD-4):

```mermaid
flowchart TD
    P[Player phones x40] --> N
    H[Host laptop, projected] --> N
    A[Admin browser] --> N
    N[Existing nginx edge, ports 80/443] --> APP[quizz app: Fastify + React SPA, one container]
    APP --> DB[(SQLite WAL on Compose volume)]
```

- **Server** (`src/server`): Fastify serves the API, the SSE streams, and the static SPA build. One module per epic.
- **Web** (`src/web`): one React SPA, three routes — `/play` (phone), `/host` (projected), `/admin` (editor). Photos served by the app under `/media/`.
- **Shared** (`src/shared`): types and constants used by both sides.
- Single app process; INV-4 (one game) removes any need for queues, workers, or a second service.
- **Lobby start rule** (Hugo, 2026-12-07): the host may start the game while players are still loading. IF any player is not ready, THEN the host screen shall display a warning.
- Core entity ownership: E01 owns quiz / question / choice; E02 owns player identity and lobby state; E03 owns game, answer, scoring; E04 reads recorded answers.

## Invariants and decisions

### AD-1 — Deploy as a sibling Compose stack on the existing VPS `[ADOPTED]`
- **Binds:** all
- **Prevents:** taking down la-chatte-a-dede-2; owning ports 80/443; new hosting spend
- **Rule:** The app shall deploy as one Docker Compose stack beside la-chatte-a-dede-2 on venanciohugo.fr. The existing nginx shall keep terminating 80/443 and reverse-proxy the app. Images shall be built in CI and pulled from GHCR.
- **Why:** Hugo's decision, 2026-12-07; nothing existing gets taken down.

### AD-2 — One TypeScript full-stack package `[ADOPTED]`
- **Binds:** all
- **Prevents:** a two-language build, split CI pipelines, cross-language type drift
- **Rule:** The app shall be one TypeScript package on Node 26 LTS. The server (Fastify) shall serve the API, the SSE streams, and the built React SPA. Player, host, and admin surfaces shall share the codebase and the container.
- **Why:** Hugo picked option A, 2026-12-07: one language across three surfaces for a 4-day build; ~150 MB RAM fits the coexistence envelope. Clears OKR-1: push latency comes from the venue network, not the framework.

### AD-3 — Push over SSE, submit by POST `[ADOPTED]`
- **Binds:** E02, E03 (E04 reads)
- **Prevents:** WebSocket upgrade config in nginx, custom heartbeat/reconnect code, per-question polling traffic
- **Rule:** WHILE a game is live, the server shall push game state over SSE and accept answers by HTTP POST. The player app shall hold one EventSource connection. The nginx SSE route shall disable proxy buffering.
- **Why:** INV-2 allows only answer submissions and next-question triggers during live play — nothing needs a client-initiated channel. EventSource reconnects by itself, which carries the drop-recovery done-when. At 40 connections, SSE cost is negligible in Node.

### AD-4 — Single Node process, SQLite on a Compose volume `[ADOPTED]`
- **Binds:** all
- **Prevents:** Postgres/Redis RAM cost, workers and queues, backup machinery
- **Rule:** The app shall run as one Node process. Data shall live in SQLite in WAL mode on a Compose volume, accessed through better-sqlite3. Live game state (current question, recorded answers) shall be persisted, so a process restart does not kill the running game.
- **Why:** ~1.5 GB worst-case envelope beside la-chatte-a-dede-2; INV-4 makes the app the single writer; 40 players is trivial write load. Clears OKR-1 Passable (40 clients) on the data path.

## Consistency conventions

| Concern | Convention |
| --- | --- |
| Player-facing language | French only (INV-6), including error messages players can see; admin and host screens French by default |
| Player identity | UUIDv4 in localStorage (INV-5); entity rows keyed by integer autoincrement |
| Dates and times | ISO-8601 UTC at rest; timer durations in milliseconds |
| API errors | JSON envelope `{ "error": { "code", "message" } }` on every non-2xx API response |
| Persistence | No ORM; prepared SQL statements via better-sqlite3 |
| Photo storage | Uploaded photos as BLOBs in SQLite, served by the app at `/media/`; Hugo picked BLOB over files, 2026-12-07: simpler, one file to back up |
| Live state | Current question index and per-participant answers persisted in SQLite, never only in memory (carries AD-4 restart rule) |
| Configuration | Environment variables declared in the Compose file; no config files baked into the image |

## Stack

Versions verified on the web, 2026-12-07. Fastify 6 is alpha — stay on 5.

| Name | Version |
| --- | --- |
| Node.js (Active LTS "Lithium") | 26.14 |
| TypeScript (native compiler) | 7.0 |
| Fastify | 5.12 |
| React | 19.3 |
| Vite | 8.4 |
| better-sqlite3 | 13.2 |
| SSE | built-in HTTP streaming, no library |

## Structural seed and operations

- **Deployment:** one Compose project on the VPS (AD-1): app container + `data` volume (SQLite + media); the existing nginx reverse-proxies, SSE route unbuffered (AD-3).
- **Timeline:** event Thursday 2026-12-11. Build E01 → E02 → E03 → E04 Tuesday through Wednesday; the 40-device rehearsal happens Wednesday evening (both confirmed by Hugo). The rehearsal is the only OKR-1 measurement (manual observation, per ticket).
- **Verification gates:** rehearsal = OKR-1 Passable (INV-2); admin walkthrough = OKR-2 (CAP-1).
- **Backup:** copy the SQLite file before the event (photos included as BLOBs); quiz content is small and the product is one evening.
- **Environments:** dev runs Compose locally on a laptop; the VPS stack serves both the rehearsal and the event.
- **Telemetry and cost:** no telemetry — OKR-1 is measured by manual observation during rehearsal, per ticket; no metered external dependencies, hosting cost is the existing VPS.
- **Directory scaffold:** `src/server` (Fastify, one module per epic), `src/web` (React SPA, three routes), `src/shared` (shared types).
- **Resource envelope:** app budget ~500 MB RSS worst case; 2 vCPU is ample for one process; 43 GB disk.
- **Core entities** (names and relationships only; columns belong to arch-epic):

```mermaid
erDiagram
    quiz ||--|{ question : contains
    question ||--|{ choice : offers
    game }o--|| quiz : runs
    game ||--o{ participant : seats
    participant ||--o{ answer : submits
    answer }o--|| question : answers
    answer }o--|| choice : picked
```

## Contract index

| Contract | Status | Owning epic | Canonical path |
| --- | --- | --- | --- |
| Quiz/question data model | to define in E01 arch-epic | E01 | — |
| Player identity + rejoin | to define in E02 arch-epic | E02 | — |
| Live game state protocol (SSE events + POST endpoints) | to define in E03 arch-epic | E03 | — |
| Recap payload | to define in E04 arch-epic | E04 | — |

## Capability map

| Epic | Capability | Module location | Governing decisions |
| --- | --- | --- | --- |
| E01 — admin editor | CAP-1 | `src/server/admin`, `src/web/admin` | AD-1, AD-2, AD-4, INV-3 |
| E02 — player join | CAP-2 | `src/server/join`, `src/web/play` | AD-1, AD-2, AD-3, AD-4, INV-1, INV-5, INV-7 |
| E03 — live game loop | CAP-3 | `src/server/live`, `src/web/host` | AD-1, AD-3, AD-4, INV-2, INV-4 |
| E04 — player recap | CAP-4 | `src/server/recap`, `src/web/play` | AD-4 |

## Explicitly deferred decisions

| Deferred | Owner | Revisit trigger |
| --- | --- | --- |
| Quiz/question/choice columns and validation rules | E01 arch-epic | E01 stories detailed |
| Photo size limit (server-side) | E01 | E01 build; must keep INV-1 preload fast |
| Answer payload shape, scoring timing constants | E03 arch-epic | E03 stories detailed |
| Recap payload exact shape | E04 arch-epic | E04 planning ("exact shape to be redefined") |
| Admin password mechanism (basic auth vs session cookie) | E01 arch-epic | E01 stories detailed; single shared password is settled |

## Assumptions

- No ORM — prepared SQL statements through better-sqlite3 only (Consistency conventions).
- Database schema applied at startup as plain SQL, no migration tool (Structural seed).
