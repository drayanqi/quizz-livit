---
name: LIVIT
description: Disco quiz night — party on the projector, clarity in the palm.
status: final
updated: 2026-12-07
---

# LIVIT — DESIGN.md

## Brand & Style

LIVIT is a disco quiz night for one room of colleagues. The division of labor is the whole design: **the projector is the stage** — full disco, glitter, neon, motion; **the phone is the paddle** — a dark, calm, uncluttered surface where a player reads a question and taps an answer in two seconds. The party lives where people look up; clarity lives where they look down.

Visual DNA comes straight from the LIVIT event art (see `../style-refs/`): disco-mirror lettering, deep violet rooms, magenta→orange neon gradients, gold sparkles. On game screens this world appears as chrome — borders, badges, headers, avatars — never as background noise under text.

## Colors

Dark-first, one mode. Two families: **stage colors** (the projected disco world) and **surface colors** (the clean player/admin world), plus one neon set used by both.

- **Stage Purple (`#2A0E4F`)** — base of the projected world. Never used behind small text.
- **Stage Deep (`#12071F`)** — vignette and text scrims on the host screen. Any text block on the disco background sits on a Stage Deep scrim (≥ 75% opacity) so white text stays readable over the busiest glitter.
- **Magenta (`#FF2D9C`)** — the brand fire. Primary actions, tile 1, highlight. The single most LIVIT color.
- **Cyan (`#35D0FF`)** — tile 2 and live-state accents (connection, presence).
- **Gold (`#FFC93C`)** — tile 3, photo frames on the host screen, podium. The "prize" color.
- **Orange (`#FF9E1B`)** — tile 4 and the timer's final 5 seconds.
- **Surface Base (`#170B26`)** — player and admin canvas. Deep purple-black: party-adjacent, but quiet.
- **Surface Raised (`#231238`)** — cards, tiles at rest, inputs on clean surfaces.
- **Ink Primary (`#FFFFFF`)** — text on dark surfaces.
- **Ink Secondary (`#B9A8D6`)** — secondary text, hints, counts.
- **Ink Disabled (`#6E5F8A`)** — disabled text and resting avatar placeholders.
- **Ink on Neon (`#1A0733`)** — the only text/icon color allowed on any neon surface (magenta, cyan, gold, orange). Verified contrast ≥ 5:1 on all four.
- **Success (`#3DDC84`)** — correct-answer confirmation, "Prêt" badge.
- **Danger (`#FF4D6D`)** — wrong-answer reveal, destructive admin actions.

Hard rule: **neon surfaces always carry Ink on Neon; dark surfaces always carry white or lavender**. Never white text on Magenta (3.4:1 — fails), never neon text on neon.

## Typography

Two voices. **Display** — the disco sign: quiz logo, timer numerals, host question text. **Text** — the reader: question text on phones, everything in the admin.

- `display`: Bungee (self-hosted, OFL), fallback `Arial Black` [ASSUMPTION: font verified for French accents during E02 build]. One weight; sizes do the ramp.
- `text`: system stack (`system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif`) — zero download, INV-1 friendly.

Ramp: phone body 17px, phone question 22px/800, phone tile label 20px/800; host question `clamp(48px, 7vw, 96px)`/800, host tile label 40px/800, timer numerals 120px display. Host text is read from 10 meters — if a size feels too big, it is still too small.

## Layout & Spacing

Scale: 4 / 8 / 12 / 16 / 24 / 32 / 48 px. One column on phones; the answer zone always sits in the bottom half of `/play/live`, thumb-reachable, never under a header.

Host screen is designed for 1920×1080 projection, minimum 1280 wide: photo left (~55%), question text and 2×2 answer tiles right, timer top-right, roster strip along the bottom. Admin is a desktop layout (≥ 1024px) — a laptop is fine, a phone is not a target.

## Elevation & Depth

Flat neon. Hierarchy comes from color and size, never shadow. The only "depth" is the host screen's layered world: background art → scrim panels → content. On clean surfaces, `surface-raised` distinguishes cards from canvas by tone alone.

## Shapes

`rounded/sm` (8px) inputs and chips; `rounded/md` (14px) answer tiles and cards; `rounded/lg` (22px) photo frames; `rounded/full` for primary buttons and avatar rings. Disco chrome favors circles and pills (mirror-tile world); clean surfaces favor soft rectangles.

## Components

- **Answer tile** — one of four neons (`tile-1..4`) + one shape each (◆ ● ▲ ■). Ink on Neon label, `rounded/md`, pressed scale 0.97. Shape echoes the color so color-blind players never guess.
- **Primary button** — Magenta pill, Ink on Neon label, 48px min height.
- **Timer** — display font numeral in a thin ring; white → Orange in the last 5s; pulse once per second (disabled under reduced motion).
- **Avatar chip** — 48px circle, ring in the player's tile color; grey Ink Disabled while loading.
- **Photo frame** — Gold 3px border, `rounded/lg` on the host; plain `surface-raised` card on phones.
- **Roster row** — avatar chip + name + state ("En attente…" / "Prêt"), used in lobby and standings.
- **LIVIT wordmark** — the event logo (`style-refs/IMG-20261207-WA0010.jpg`), white-background version never placed on dark without its white card.

## Do's and Don'ts

| Do | Don't |
|---|---|
| Disco on the projector: background art, glitter, motion | Disco backgrounds behind phone question text |
| Dark text on every neon surface | White text on Magenta, Cyan, Gold or Orange |
| Scrim panels over art when text sits on the host background | Text directly over glitter |
| Shapes + colors on the four tiles | Color alone to tell answers apart |
| One disco background loop, slow and subtle | Fast strobing or moving glitter behind text |
| System font for reading, Bungee for signs | Webfonts for body text (INV-1 preload cost) |
