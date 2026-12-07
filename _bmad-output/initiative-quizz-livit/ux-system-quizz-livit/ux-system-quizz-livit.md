---
title: "quizz-livit UX System"
template: ux-system
status: final
created: 2026-12-07
updated: 2026-12-07
sources:
  - ../initiative-quizz-livit.md
  - ../arch-spine-quizz-livit/arch-spine-quizz-livit.md
  - ../style-refs/README.md
companions:
  - DESIGN.md
  - EXPERIENCE.md
---

# quizz-livit UX System

## Table of Contents

- [Design brief and foundation](#design-brief-and-foundation)
- [Visual identity and tokens](#visual-identity-and-tokens)
- [Information architecture](#information-architecture)
- [Component and state patterns](#component-and-state-patterns)
- [Interaction and accessibility](#interaction-and-accessibility)
- [Key system flows](#key-system-flows)
- [Artifacts and handoffs](#artifacts-and-handoffs)
- [Open questions](#open-questions)

## Design brief and foundation

LIVIT disco quiz night, one evening, three browser surfaces. Contracts: [DESIGN.md](DESIGN.md) (visual tokens) and [EXPERIENCE.md](EXPERIENCE.md) (behavior). Sources: the [initiative ticket](../initiative-quizz-livit.md) (INV-1..7, OKRs) and the [architecture spine](../arch-spine-quizz-livit/arch-spine-quizz-livit.md) (`/play`, `/host`, `/admin` routes, SSE live states, dark-only is compatible with AD-2's SPA). Form factor settled: phones 360–430px, host projected 1920×1080, admin desktop ≥ 1024px. Posture: ad-hoc token set, no inherited UI system, no formal WCAG (basic legibility floor). Direction confirmed by Hugo, 2026-12-07, from the event art: **clean, readable game screens with disco chrome; the projected host screen goes full disco.**

## Visual identity and tokens

Full token set in [DESIGN.md](DESIGN.md): stage palette (purple/deep) vs clean surfaces (`#170B26`/`#231238`), neon set Magenta/Cyan/Gold/Orange shared by both worlds, four answer-tile neons each paired with a shape. Typography: Bungee display [ASSUMPTION: self-hosted OFL, French accents verified during build] + system text stack (zero webfont cost on the critical path, INV-1). Contrast verified: neon surfaces carry `#1A0733` ink (≥ 5:1), dark surfaces carry white/lavender (≥ 8:1); host text always sits on a Stage Deep scrim over the disco art.

## Information architecture

Ten surfaces across three routes in [EXPERIENCE.md#information-architecture](EXPERIENCE.md#information-architecture): `/play` (join → lobby → live → recap), `/host` (setup → live → podium), `/admin` (login → quiz list → question editor). No nav chrome — each surface is a full-screen state advanced by the flow. Breakpoints per surface; landscape phones keep the 2×2 tile grid.

## Component and state patterns

Shared anatomy in [DESIGN.md#components](DESIGN.md#components), behavior in [EXPERIENCE.md#component-patterns](EXPERIENCE.md#component-patterns): one-tap answer lock (no confirm dialog at 15s), timer with Orange last-5s rule, avatar picker (~12 [ASSUMPTION]), roster row with honest « Prêt » badge (INV-1, never timer-faked). State patterns in [EXPERIENCE.md#state-patterns](EXPERIENCE.md#state-patterns) cover the drop-recovery overlay, missed-question scoring, admin upload errors, and the host start warning (Hugo's rule, 2026-12-07: start always enabled, warning when stragglers remain).

## Interaction and accessibility

Primitives in [EXPERIENCE.md#interaction-primitives](EXPERIENCE.md#interaction-primitives): optimistic taps, host keyboard advance (`Space`/`→` [ASSUMPTION: confirmed in E03 build]), banned patterns (pull-to-refresh in game, hover UI, carousels). Legibility floor in [EXPERIENCE.md#accessibility-floor](EXPERIENCE.md#accessibility-floor): 48px targets, shape+color tiles, scrim-enforced contrast, `prefers-reduced-motion` stops the disco loop. No formal WCAG — recorded as an explicit choice.

## Key system flows

Five named-protagonist flows in [EXPERIENCE.md#key-flows](EXPERIENCE.md#key-flows): Léa joins by QR (E02), Karim answers (E03), Léa drops and recovers (E03/E02 contract), Marie prepares 40 questions unassisted (E01, OKR-2), the host runs the evening (E03, includes the start warning). Each carries its climax beat and failure path; the drop-recovery flow binds the E02 identity contract to E03's missed-question scoring.

## Artifacts and handoffs

- Event art inputs: [`../style-refs/`](../style-refs/README.md) — LIVIT wordmark (WA0010), projected disco background (WA0011), Santa LIVIT (WA0008), disco dog (WA0009).
- Host live-screen mockup for the "full disco" call: `mockups/host-live.html` — react to it, keepers stay in `mockups/`.
- No external design-tool handoff (Stitch/Figma) in play.

## Open questions

<!-- optional. Unsettled UX questions with owner and revisit trigger; log blocking visual/behavioral decisions before Finalize. -->

- Display font: Bungee assumed — confirm it renders French accents and the right party tone in the mockup. Owner: Hugo, at mockup review; fallback is a heavier system stack, no block.
- Avatar set: ~12 cartoonish avatars assumed, licensing cleared before E02 build (ticket assumption). Owner: Hugo.
- Photo crop: photos display as uploaded, no cropping tool in v1 [ASSUMPTION]. Owner: Hugo, during E01 build if the admin wants crop.
