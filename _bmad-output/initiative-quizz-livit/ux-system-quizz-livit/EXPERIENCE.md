---
name: LIVIT
status: final
updated: 2026-12-07
sources:
  - ../initiative-quizz-livit.md
  - ../arch-spine-quizz-livit/arch-spine-quizz-livit.md
  - ../style-refs/README.md
---

# LIVIT — Experience Spine

## Foundation

Three browser surfaces, one evening: **`/play`** (40 player phones), **`/host`** (the projected laptop — the stage), **`/admin`** (the content editor). Dark mode only, French only on player and host surfaces (INV-6), browser responsive (INV-7). Visual identity lives in `DESIGN.md`; this spine owns behavior. No inherited UI system — small ad-hoc token set in `DESIGN.md`. Formal WCAG not opted in; the floor below is basic human legibility. `DESIGN.md` and `EXPERIENCE.md` win on conflict with any mockup or import.

## Information Architecture

| Surface | Route | Reached from | Purpose |
|---|---|---|---|
| Join | `/play` | QR scan, lands directly on the quiz | Name + avatar pick |
| Lobby | `/play/lobby` | Join done | Waiting → ready while everything preloads (INV-1) |
| Live | `/play/live` | Host starts | Question, answer, reveal |
| Recap | `/play/recap` | Quiz end | Per-question correctness + answer position |
| Host setup | `/host` | Host laptop | Pick quiz, giant QR, lobby roster |
| Host live | `/host/live` | Start | Question → reveal → standings, chained |
| Podium | `/host/podium` | Last reveal | Top 3 celebration + full standings |
| Admin login | `/admin` | Password gate | One shared password, no accounts |
| Quiz list | `/admin/quizzes` | Login | Create, open, duplicate a quiz |
| Question editor | `/admin/quiz/{id}` | Quiz list | Photo, text, 4 choices, correct one |

Breakpoints: `/play` designed 360–430px portrait (landscape allowed, tiles stay 2×2); `/host` designed 1920×1080, floor 1280; `/admin` floor 1024px. No navigation chrome inside a surface — each route is a full-screen state; moving forward is always host- or flow-driven, never a menu.

## Voice and Tone

Tutoiement, short, festive but never chatty. The app talks like a colleague hosting a party, not like a system.

| Do | Don't |
|---|---|
| « C'est parti ! » | « Le jeu va débuter » |
| « Réponse enregistrée » | « Votre réponse a bien été validée » |
| « Reconnexion… ton score est gardé » | « Erreur réseau » |
| « Bienvenue {name} ! Choisis ton avatar » | « Veuillez sélectionner un avatar » |
| « Pas de réponse — 0 pt » | « Vous n'avez malheureusement pas répondu à temps » |
| « Photo trop lourde (max {limit}) » | « Échec du téléversement » |

Exclamation marks are welcome. Jargon, apologies and passive voice are not.

## Component Patterns

Behavioral. Visual specs live in `DESIGN.md.Components`.

| Component | Use | Behavioral rules |
|---|---|---|
| Answer tile | `/play/live`, mirrored on host | One tap locks it in: pressed state + « Réponse enregistrée » instantly, no confirm dialog, no resubmit. |
| Timer | Host (giant) + phone (ring) | 15s; last 5s turns Orange; at 0 the host screen auto-flows to reveal. |
| Avatar picker | Join | Grid of ~12 avatars [ASSUMPTION: count per ticket "a dozen"], tap to select, ring highlights, « C'est parti » confirms. |
| Roster row | Lobby, standings, host setup | Name + avatar chip + state; appears in host list within a second of join. |
| Ready badge | Lobby | Grey « En attente… » until the client reports full preload (INV-1), then green « Prêt ». Never faked by a timer. |
| Reconnect overlay | `/play` | Full-screen, « Reconnexion… ton score est gardé », auto-dismisses when the stream returns; no manual retry button. |
| Photo frame | Question editor + live screens | Admin crops nothing; the photo displays as uploaded, contained. |
| Correct-answer mark | Question editor | One explicit toggle among the 4 choices (INV-3); saving without it is blocked with « Marque la bonne réponse ». |

## State Patterns

| State | Surface | Treatment |
|---|---|---|
| Lobby waiting | Lobby + host | Avatar grey, « En attente… »; host roster shows the same state. |
| Lobby ready | Lobby + host | « Prêt » badge; host start button counts ready players (rule below). |
| Host start with stragglers | Host | Start always enabled; IF any player is not ready, THEN a warning shows before the game starts (Hugo, 2026-12-07). |
| Answer locked | Phone | Tile pressed + « Réponse enregistrée »; the wait is the reveal, no progress spinner. |
| Missed question (drop / timeout) | Reveal | « Pas de réponse — 0 pt »; the player stays in the game. |
| Reconnecting | Phone | Full-screen overlay, auto-dismiss on stream return; score and avatar restored from UUID (INV-5). |
| Quiz with no questions | Admin | Editor opens with « Ajoute ta première question » CTA. |
| Upload too heavy | Admin | Inline error « Photo trop lourde (max {limit}) » — limit owned by E01. |
| Host with no players | Host setup | Giant QR + « En attente des joueurs… », roster fills live. |
| Podium | Host + phones | Top 3 in Gold on host; every phone gets its own rank + recap CTA. |

## Interaction Primitives

- Tap once to act; feedback is instant and optimistic; nothing waits for a server round-trip to show state.
- Host keyboard: `Space` / `→` advances to the next step; click works everywhere [ASSUMPTION: shortcut set confirmed in E03 build].
- Back is flow-driven: players never navigate backward mid-question; leaving and returning restores state (INV-5).
- **Banned:** pull-to-refresh during a live game (the reconnect overlay owns recovery), confirm dialogs before answering, carousels, hamburger menus, hover-dependent UI, double-tap zoom on answer tiles.

## Accessibility Floor

Basic human legibility, no formal WCAG target (not opted in).

- Contrast rules as enforced in `DESIGN.md`: neon → Ink on Neon (≥ 5:1), dark → white/lavender (≥ 8:1); host text always on a scrim over art.
- Answer tiles pair color with a shape (◆ ● ▲ ■) — color never carries meaning alone.
- Tap targets ≥ 48px; answer tiles fill half the phone width.
- `prefers-reduced-motion`: host background loop and timer pulse stop; content is identical.
- Player-facing text is French, 25 words per clause maximum, no abbreviations players must decode.

## Inspiration & Anti-patterns

- **Lifted from Kahoot:** the four colored answer tiles and the projected question rhythm; we add shape redundancy and skip room codes (QR lands directly on the quiz).
- **Lifted from the LIVIT art:** stage/clean split — the party is projected, the paddle is calm.
- **Rejected — full-disco phones:** Hugo's call, 2026-12-07: readability beats ambiance on the answer surface.
- **Rejected — nickname moderation, multiple games, native app:** forge Locked/Rejected list; out of scope by decision.
- **Rejected — light mode:** one evening in a dim room; dark only.

## Key Flows

### Flow 1 — Léa rejoint la partie (E02)

1. Léa scans the QR code on the projector.
2. `/play` opens directly on the quiz: name field first.
3. She types « Léa », picks the disco-dog avatar from the grid.
4. « C'est parti » → lobby; the app preloads every question photo and all avatars (INV-1).
5. Her avatar turns from « En attente… » to « Prêt » — and appears on the host roster within a second.
6. **Climax:** she sees herself on the big screen before she lowers her phone.

Failure: she reloads mid-join → UUID in localStorage restores her name and avatar; nothing retyped (INV-5).

### Flow 2 — Karim répond (E03)

1. The host launches question 7; Karim's phone already holds it (preloaded).
2. Photo large, question text, four neon tiles with shapes.
3. He taps Gold ▲ at 4.2s: tile presses, « Réponse enregistrée » — locked.
4. The wait is social: answer count ticks up; no spinner.
5. Reveal: correct answer floods Gold; his tile shows position and points.
6. **Climax:** he was 2nd fastest — « 2e — 912 pts » in his ring color.

Failure: he taps nothing before 0 → reveal shows « Pas de réponse — 0 pt », game continues.

### Flow 3 — Léa perd le réseau (E03, drop recovery)

1. Venue Wi-Fi drops her phone mid-question.
2. Reconnect overlay: « Reconnexion… ton score est gardé ».
3. She comes back within the minute; overlay auto-dismisses.
4. **Climax:** same avatar, same score, right back on the live question.

Failure: the drop swallows question 9 entirely → recap marks it « Pas de réponse — 0 pt »; missed questions never block the game (done-when).

### Flow 4 — Marie prépare le quiz (E01, OKR-2)

1. Marie opens `/admin`, types the shared password.
2. Quiz list: « Crée un quiz » → « Quiz de la soirée ».
3. Question editor: she uploads the photo, types the question, fills 4 choices, toggles the correct one.
4. « Enregistrer » → the question appears in the list, thumbnail visible.
5. **Climax:** 40 questions in, she never needed a developer — photos included.

Failure: a photo exceeds the limit → inline « Photo trop lourde (max {limit}) », nothing else lost; her typed text stays.

### Flow 5 — Le host anime la soirée (E03)

1. Host opens `/host`, picks the quiz, the giant QR appears.
2. The roster fills live; ready count ticks toward 40.
3. « Lancer » at 38/40 — warning shows (start rule), host confirms: players still loading just join late.
4. Each question: photo + timer on stage, phones answer, reveal floods the room.
5. Standings between questions; « Question suivante » chains with one keypress.
6. **Climax:** podium — top 3 in Gold on the big screen, every phone shows its own recap (E04).

Failure: the app process restarts mid-game → live state restored from SQLite (AD-4), the host presses Space and the evening continues.
