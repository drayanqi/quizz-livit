---
title: "E01 — Admin content studio"
template: prd-epic
status: final
created: 2026-12-07
updated: 2026-12-07
sources:
  - ../../../initiative-quizz-livit.md
  - ../epic-admin-editor.md
  - ../../../arch-spine-quizz-livit/arch-spine-quizz-livit.md
  - ../../../ux-system-quizz-livit/ux-system-quizz-livit.md
  - ../../../ux-system-quizz-livit/EXPERIENCE.md
  - ../../../ux-system-quizz-livit/DESIGN.md
  - ../../../forge-quizz-livit/forge-quizz-livit.md
---

# E01 — Admin content studio

## Table of Contents

- [Context](#context) — objective, CAP-1, OKR-2 band, in and out of scope
- [Journeys and flows](#journeys-and-flows) — E01-UJ-1..3, Marie's three trips through the editor
- [Requirements](#requirements) — E01-REQ-01..19, atomic EARS clauses
- [Rules, edge cases and failure modes](#rules-edge-cases-and-failure-modes) — refuse-and-keep table
- [Instrumentation](#instrumentation) — how OKR-2 is proven
- [Seams](#seams) — what E02–E04 consume from this epic
- [Product specifics](#product-specifics) — voice, IA, platform pointers
- [Changes to the parent](#changes-to-the-parent) — optional photo, applied 2026-12-07
- [Chunky story slice map](#chunky-story-slice-map) — journey-shaped stories and REQ coverage
- [Open questions](#open-questions) — E01-OQ-1..2 and one for epic-live-game-loop

## Context

Marie, a non-developer admin, prepares the evening's quizzes alone behind one shared password: she creates quizzes of ~40 questions, and each question carries a photo displayed large — or the LIVIT logo when there is none — the question text, 4 answer choices, and the correct one marked. This epic produces and owns the quiz / question / choice data model ([shared nouns](../../../arch-spine-quizz-livit/arch-spine-quizz-livit.md#consistency-conventions)) that epic-player-join, epic-live-game-loop and epic-player-recap consume — the spine's core contract ([architecture spine, Contract index](../../../arch-spine-quizz-livit/arch-spine-quizz-livit.md#contract-index)).

- Parent: [initiative PRD](../../../initiative-quizz-livit.md) — this epic owns **CAP-1** and moves **OKR-2 → Passable** (confirmed by Hugo, 2026-12-07): the pre-event admin walkthrough demo shows her creating the full ~40-question quiz with photos, no developer help.
- Binding invariant, verbatim from the parent: **INV-3 — Single correct answer:** "Every question shall have exactly one correct answer among exactly 4 choices."
- In scope, settled with Hugo 2026-12-07: quiz management — create, rename, duplicate, delete; adding questions and drag-and-drop reordering, up to 100 questions per quiz (Hugo: "1 to 100, generous" — order of magnitude, not a hard product rule); optional question photo with the LIVIT logo as fallback; an admin-side question preview.
- Out for this epic: multi-user accounts, emails, password recovery (parent boundary); question authoring assistance or content generation (parent boundary); photo cropping — photos display as uploaded ([UX system](../../../ux-system-quizz-livit/ux-system-quizz-livit.md), open question there); avatar set and player identity (epic-player-join).

## Journeys and flows

### E01-UJ-1 — Marie opens the admin and starts a quiz

Marie, the non-developer admin, at her desktop (≥ 1024 px) before the event.

1. She opens `/admin`; the gate asks for the shared password. (E01-REQ-01)
2. She types it → the quiz list appears. A wrong password shows an inline error and the gate stays put. (E01-REQ-02, E01-REQ-04)
3. She taps « Crée un quiz », names it « Quiz de la soirée » → the editor opens with « Ajoute ta première question ». (E01-REQ-03)
4. **Value:** her quiz exists, empty, ready for content — no developer involved.

### E01-UJ-2 — Marie writes a question, photo or not

Still Marie, inside the question editor.

1. She adds a question: she uploads a photo or skips it — without a photo, the LIVIT logo stands where the photo would display. (E01-REQ-13)
2. She types the question text and the 4 choices, then toggles the correct one. (E01-REQ-10)
3. She saves → the question lands in the list with its image (photo or logo). Saving without the correct mark is blocked: « Marque la bonne réponse » (INV-3). (E01-REQ-09, E01-REQ-11, E01-REQ-12)
4. She opens the preview: the question renders exactly as players will see it, logo included. (E01-REQ-17)
5. **Failure:** a photo over the server-side limit → inline « Photo trop lourde (max {limit}) »; her typed text stays. (E01-REQ-14)

### E01-UJ-3 — Marie arranges questions and manages quizzes

Back in the editor, then the quiz list.

1. She drags question 12 up between questions 3 and 4; the new order sticks at once. (E01-REQ-16)
2. On the quiz list she duplicates « Quiz de la soirée » to try a variant. (E01-REQ-06)
3. She renames a quiz and deletes the one she dropped, after confirming; the list shows what survives. (E01-REQ-05, E01-REQ-07, E01-REQ-08, E01-REQ-18)
4. **Value:** by Wednesday the list holds exactly the quizzes for the evening.

## Requirements

- **E01-REQ-01 — Password gate:** WHEN a visitor submits the shared password on `/admin`, the app shall show the quiz list.
- **E01-REQ-02 — Wrong password:** IF the submitted password is wrong, THEN the app shall show an inline error and stay on the gate.
- **E01-REQ-03 — Create quiz:** WHEN the admin submits a new quiz name, the app shall create the quiz and open its question editor.
- **E01-REQ-04 — Quiz list:** WHEN the admin opens the quiz list, the app shall show every quiz by name.
- **E01-REQ-05 — Rename quiz:** WHEN the admin submits a new name for a quiz, the app shall rename that quiz.
- **E01-REQ-06 — Duplicate quiz:** WHEN the admin duplicates a quiz, the app shall copy its questions — order, photos, marks — and name the copy « Copie de {name} ».
- **E01-REQ-07 — Delete confirmation:** WHEN the admin asks to delete a quiz, the app shall first show a confirmation naming the quiz and its question count.
- **E01-REQ-08 — Delete quiz:** WHEN the admin confirms the deletion, the app shall remove the quiz with its questions and photos.
- **E01-REQ-09 — Save question:** WHEN the admin saves a question, the app shall store it with its text, 4 choices, correct mark and photo when present.
- **E01-REQ-10 — Exactly 4 choices:** The editor shall require exactly 4 answer choices per question. (INV-3)
- **E01-REQ-11 — Correct mark required:** IF the admin saves a question without a marked correct answer, THEN the editor shall refuse the save with « Marque la bonne réponse ». (INV-3)
- **E01-REQ-12 — Incomplete question refused:** IF the question text or one choice is missing, THEN the editor shall refuse the save with an inline error.
- **E01-REQ-13 — Photo optional, logo fallback:** WHERE a question has no photo, the app shall display the LIVIT logo as the question image.
- **E01-REQ-14 — Photo weight limit:** IF the admin uploads a photo over the server-side weight limit, THEN the editor shall refuse it with « Photo trop lourde (max {limit}) ».
- **E01-REQ-15 — Question cap:** WHEN a quiz holds 100 questions, THEN the editor shall refuse to add a 101st.
- **E01-REQ-16 — Drag-and-drop reorder:** WHEN the admin drops a question on a new position, the editor shall save the new order at once.
- **E01-REQ-17 — Question preview:** WHEN the admin previews a question, the app shall render image, text and 4 choices as a player sees them.
- **E01-REQ-18 — Delete question:** WHEN the admin deletes a question, the app shall remove it and its photo from the quiz.
- **E01-REQ-19 (OKR-2) — Walkthrough proof:** WHEN the pre-event walkthrough runs, the admin shall create a ~40-question quiz with photos in the editor without developer help.

## Rules, edge cases and failure modes

| Case | What the product does |
| --- | --- |
| Wrong shared password | Inline error on the gate; no quiz list shown. (E01-REQ-02) |
| Photo over the server-side weight limit | Inline « Photo trop lourde (max {limit}) »; the question form keeps every typed field. Limit value: E01-OQ-1. (E01-REQ-14) |
| Save without a marked correct answer | Blocked: « Marque la bonne réponse » (INV-3). (E01-REQ-11) |
| Save with an incomplete question — no text, fewer than 4 choices | Blocked with the same inline pattern until complete. (E01-REQ-12) |
| The quiz already holds 100 questions | The editor refuses a 101st; the cap is Hugo's "1 to 100" order of magnitude. (E01-REQ-15) |
| Delete a quiz | Confirmation naming the quiz and its question count, then the quiz, its questions and photos are removed. (E01-REQ-07, E01-REQ-08) |
| Duplicate a quiz | Full copy — questions, photos, correct marks, order — named « Copie de {name} ». (E01-REQ-06) |
| Reorder questions | Drag and drop; the order is saved at once, no separate save step. (E01-REQ-16) |
| Quiz with zero questions | Exists and opens with « Ajoute ta première question »; whether the host may pick it at game time is epic-live-game-loop's call. |
| Two people edit the same quiz at once | Out — one admin prepares the content, one evening. |

## Instrumentation

| Proof | Band | Where read | By whom |
| --- | --- | --- | --- |
| Pre-event walkthrough demo: the admin creates a ~40-question quiz with photos unassisted (E01-REQ-19) | OKR-2 → Passable | Manual observation, demo before the event | Hugo with the admin |

No telemetry — the spine records none; OKR-2 is measured by this manual walkthrough, per the parent ticket.

## Seams

| Other side | What this epic gives or needs | Owner | When unavailable |
| --- | --- | --- | --- |
| epic-player-join (E02) | Consumes the quiz / question / choice model to preload media before « Prêt » (INV-1); a question may carry no photo — the consumer renders the LIVIT logo (E01-REQ-13) | E01 produces | E02 build starts after E01; nothing to preload until a quiz exists |
| epic-live-game-loop (E03) | Reads quizzes, questions, choices and correct marks to run the game and score; may the host pick a zero-question quiz is their open question | E01 produces | No game can run without a saved quiz |
| epic-player-recap (E04) | Reads questions and choices to render the per-question recap | E01 produces | Recap renders from recorded answers plus this model |
| E01 arch-epic (Winston) | Defines the model's columns, validation and the admin password mechanism (basic auth vs session cookie) — deferred there by the spine | Winston / E01 arch-epic | Stories cannot be detailed before it |

## Product specifics

### Voice and layout

Admin screens speak French, tutoiement, festive but never chatty — « Photo trop lourde (max {limit}) », not « Échec du téléversement » ([EXPERIENCE.md, Voice and Tone](../../../ux-system-quizz-livit/EXPERIENCE.md#voice-and-tone)). The admin surface is `/admin` → login → quiz list → question editor, full-screen states, no navigation chrome, desktop ≥ 1024 px ([EXPERIENCE.md, Information Architecture](../../../ux-system-quizz-livit/EXPERIENCE.md#information-architecture)). Browser only, responsive (INV-7); admin language follows the spine's convention (French by default). The admin surface is reached at `https://livit.venanciohugo.fr/admin`; the domain and its nginx vhost belong to the parent's public hosting touch point, owned by epic-player-join.

## Changes to the parent

Agreed with Hugo 2026-12-07, applied in this run:

1. **Question photo becomes optional.** The parent [initiative PRD](../../../initiative-quizz-livit.md) Description and CAP-1 now read "photo displayed large when present, the LIVIT logo otherwise". The parent done-when "creates a ~40-question quiz with photos" is untouched — the walkthrough quiz includes photos.
2. **Ticket sync (Sofia).** The [epic-admin-editor ticket](../epic-admin-editor.md) Description still says "each question carries a photo displayed large" — Sofia adopts the new wording when she refines the epic. Sibling epics are affected only through the data model: a question may carry no image.
3. **UX delta (Sally).** [EXPERIENCE.md](../../../ux-system-quizz-livit/EXPERIENCE.md) Photo frame and Flow 4 gain the no-photo → LIVIT logo rule; this run does not edit the UX doc — hand to Sally before E01 design work.
4. **Public URL set.** Hugo fixed the product URL: `https://livit.venanciohugo.fr`. The parent touch point and Notes now name it; AD-1 (existing nginx edge, reverse-proxy) is unchanged — the vhost is a config detail for epic-player-join build, first owner of the hosting touch point. Sofia syncs the [epic-player-join ticket](../epic-player-join/epic-player-join.md) when refining it.

## Chunky story slice map

Three chunky stories, each verifiable end to end by watching Marie work. Validation and error handling ride inside the journeys; no standalone setup story.

**S1 — « La porte et le premier quiz »** — Marie passes the shared-password gate and creates a named quiz from an empty list.
Delivers: E01-UJ-1 (all beats) — E01-REQ-01..04.

**S2 — « Écrire des questions, photo ou logo »** — Marie adds, previews and saves complete questions with or without photos, blocked cleanly when something is missing or too heavy.
Delivers: E01-UJ-2 (all beats) — E01-REQ-09..15, E01-REQ-17, E01-REQ-18.

**S3 — « Ranger et multiplier les quiz »** — Marie reorders by drag and drop, then duplicates, renames and deletes quizzes behind a safe confirmation.
Delivers: E01-UJ-3 (all beats) — E01-REQ-05..08, E01-REQ-16.

### 100% REQ Coverage Matrix

| Item | Owning story |
| --- | --- |
| E01-REQ-01..04 — gate, wrong password, create, quiz list | S1 |
| E01-REQ-05..08 — rename, duplicate, delete confirmation, delete | S3 |
| E01-REQ-09..15 — save, 4 choices, correct mark, incomplete, photo optional, weight limit, cap | S2 |
| E01-REQ-16 — drag-and-drop reorder | S3 |
| E01-REQ-17 — question preview | S2 |
| E01-REQ-18 — delete question | S2 |
| E01-REQ-19 (OKR-2) — walkthrough proof | S1 + S2 + S3 — the demo needs all three |
| INV-3 — single correct answer (via E01-REQ-10 + E01-REQ-11) | S2 |

Zero uncovered items: every REQ, the (OKR-2) measurement and the binding INV-3 map to an owning story.

## Open questions

- **E01-OQ-1 — Photo weight limit value:** the server-side photo weight limit, sized so the INV-1 lobby preload finishes while players wait seconds, not tens of seconds. Owner: Hugo; needed at E01 build start; blocks the {limit} in E01-REQ-14.
- **E01-OQ-2 — Photo crop:** out by assumption — photos display as uploaded ([UX system, Open questions](../../../ux-system-quizz-livit/ux-system-quizz-livit.md#open-questions)). Owner: Hugo; reopened only if the admin asks during E01 build; blocks nothing here.
- **For epic-live-game-loop (their call):** « est-ce que le host peut lancer un quiz sans question ? » — Owner: epic-live-game-loop planning; blocks nothing in this epic.
