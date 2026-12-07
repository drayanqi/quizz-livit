---
id: 1
type: story
title: "La porte et le premier quiz"
parent: epic-admin-editor
covers: [E01-REQ-01, E01-REQ-02, E01-REQ-03, E01-REQ-04, E01-REQ-19, E01-REQ-20]
okrs: [OKR-2]
invariants: []
context: [_bmad-output/initiative-quizz-livit/ux-system-quizz-livit/EXPERIENCE.md, _bmad-output/initiative-quizz-livit/ux-system-quizz-livit/DESIGN.md, _bmad-output/initiative-quizz-livit/arch-spine-quizz-livit/arch-spine-quizz-livit.md, _bmad-output/initiative-quizz-livit/tickets/epic-admin-editor/contract.yaml]
after: []
refined: true
hitl: false
risk: medium
---

# La porte et le premier quiz

## Description

Marie opens /admin, passes the shared-password gate — a wrong one stays on the gate with an inline error — and creates a named quiz from an empty list. This story owns the app scaffold (Fastify + React SPA + SQLite per the spine) and the quiz table of the contract.

## Requirements

- **E01-REQ-01 — Password gate:** WHEN a visitor submits the shared password on `/admin`, the app shall show the quiz list.
- **E01-REQ-02 — Wrong password:** IF the submitted password is wrong, THEN the app shall show an inline error and stay on the gate.
- **E01-REQ-03 — Create quiz:** WHEN the admin submits a new quiz name, the app shall create the quiz and open its question editor.
- **E01-REQ-04 — Quiz list:** WHEN the admin opens the quiz list, the app shall show every quiz by name.
- **E01-REQ-20 — Password throttling:** IF more than 10 password attempts arrive within one minute, THEN the app shall refuse further attempts until the window resets.
- **E01-REQ-19 (OKR-2) — Walkthrough proof:** WHEN the pre-event walkthrough runs, the admin shall create a ~40-question quiz with photos in the editor without developer help.

## Invariants & Boundaries

- Must not change: the quiz/question contract consumed by E02–E04 ([contract.yaml](../../contract.yaml)); the password gates only the admin area — player, host and media routes stay open.
- No accounts, no recovery: the gate is one shared password, full stop (epic boundary).

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E01-REQ-01 | Shared password submitted on /admin | Quiz list appears | Automated test |
| E01-REQ-02 | Wrong password submitted | Inline error on the gate, no list | Negative test |
| E01-REQ-03 | New name « Quiz de la soirée » submitted | Quiz created; editor opens with « Ajoute ta première question » | Automated test |
| E01-REQ-04 | Quiz list opened | Every quiz by name | Automated test |
| E01-REQ-20 | 11th attempt inside the same minute | Attempt refused until the window resets | Negative test |
| E01-REQ-19 | Pre-event walkthrough | Gate passed and first quiz created unassisted | Manual demo (Hugo + admin) |

Verify: On /admin a wrong password shows an inline error and keeps the gate; the right one shows the quiz list; creating « Quiz de la soirée » opens its empty editor; the 11th attempt inside a minute is refused.

## References

- parent — _bmad-output/initiative-quizz-livit/tickets/epic-admin-editor/epic-admin-editor.md, section Requirements
- design — _bmad-output/initiative-quizz-livit/ux-system-quizz-livit/EXPERIENCE.md#information-architecture
- design — _bmad-output/initiative-quizz-livit/ux-system-quizz-livit/EXPERIENCE.md#state-patterns
- design — _bmad-output/initiative-quizz-livit/ux-system-quizz-livit/DESIGN.md
- architecture — _bmad-output/initiative-quizz-livit/arch-spine-quizz-livit/arch-spine-quizz-livit.md (AD-2, AD-4)
- architecture — _bmad-output/initiative-quizz-livit/tickets/epic-admin-editor/contract.yaml (admin_auth, schema: quiz)

## Notes

- Decision: 2026-12-07 — Login by POST + HttpOnly session cookie; native basic auth cannot render the inline error (E01-REQ-02). Throttle: max 10 attempts per minute (Hugo).
- Decision: 2026-12-07 — The password value is generated once and lives only in the Compose environment, never in the tree.
- Status: 2026-12-07 — built by bmad-build-auto, merged via commit 34c79f8.
