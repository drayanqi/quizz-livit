---
id: 2
type: story
title: "L'adresse du soir"
parent: epic-player-join
covers: [E02-REQ-12, E02-REQ-13, E02-REQ-14, E02-REQ-15]
okrs: [OKR-1]
invariants: []
context: [deploy/SECRETS.md, _bmad-output/initiative-quizz-livit/arch-spine-quizz-livit/arch-spine-quizz-livit.md, _bmad-output/initiative-quizz-livit/tickets/epic-player-join/contract.yaml]
after: [1]
refined: false
hitl: true
risk: medium
---

# L'adresse du soir

## Description

The public front door goes live: a DNS A record for `livit.venanciohugo.fr` → `179.237.99.47`, a new `server_name livit.venanciohugo.fr` server pair in la-chatte-a-dede-2's nginx config proxying to `http://127.0.0.1:3210` — the SSE location with `proxy_buffering off;` per AD-3 — and the certbot webroot certificate renewed by the existing hook. A one-time, cross-project change on the shared VPS: partially manual, executable over SSH. The exact steps live in [deploy/SECRETS.md](../../../../../deploy/SECRETS.md), section « Public URL — livit.venanciohugo.fr ».

## Requirements

- **E02-REQ-12 — DNS record:** WHEN the public URL is wired, the DNS shall carry an A record `livit.venanciohugo.fr` → `179.237.99.47`.
- **E02-REQ-13 — HTTPS vhost:** WHEN the vhost is live, nginx shall serve `livit.venanciohugo.fr` on 443 and proxy to `http://127.0.0.1:3210`, with a certbot-issued certificate renewed by the existing hook.
- **E02-REQ-14 — SSE unbuffered:** WHERE the vhost proxies the SSE route, nginx shall set `proxy_buffering off;`. (AD-3)
- **E02-REQ-15 (OKR-1) — Rehearsal join proof:** WHEN the 40-device rehearsal runs, the app shall seat 40 clients joined by the QR URL as ready in the lobby with no player-visible lag.

## Invariants & Boundaries

- Coexistence rule (AD-1): a new, separate server pair in la-chatte-a-dede-2's nginx — the existing server blocks, ports and renewals are untouched; rollback is removing the vhost file and reloading.
- The QR image itself is rendered by E03's host setup; this story delivers the URL it encodes (verified by opening `/play` directly).
- hitl: only the DNS step needs a person with Hugo's registrar console; the nginx and certbot steps run over SSH.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E02-REQ-12 | `dig livit.venanciohugo.fr` | Resolves to 179.237.99.47 | Manual check (after DNS TTL) |
| E02-REQ-13 | https://livit.venanciohugo.fr/play from an outside network | Serves over valid HTTPS, proxied to the app | Manual check (phone on cellular) |
| E02-REQ-14 | SSE event read through the vhost (`curl -N`) | Events arrive immediately, not buffered | Automated test (curl script) |
| E02-REQ-13 | Certificate issued; renewal hook runs | Let's Encrypt cert for livit.venanciohugo.fr; nginx reloaded | Manual check (SSH) |
| E02-REQ-15 | 40-device rehearsal | 40 phones join by the public URL | Manual demo (rehearsal) |

Verify: From a phone on cellular, open https://livit.venanciohugo.fr/play — the app serves over a valid certificate; an SSE stream read through the vhost delivers events immediately; la-chatte-a-dede-2 still serves its own domain untouched.

## References

- parent — _bmad-output/initiative-quizz-livit/tickets/epic-player-join/epic-player-join.md, section Requirements
- ops — deploy/SECRETS.md, section « Public URL — livit.venanciohugo.fr »
- architecture — _bmad-output/initiative-quizz-livit/arch-spine-quizz-livit/arch-spine-quizz-livit.md (AD-1 sibling stack, AD-3 unbuffered SSE)
- architecture — _bmad-output/initiative-quizz-livit/tickets/epic-player-join/contract.yaml (public_url)

## Notes

- Status: 2026-12-07 — DONE (built by the orchestrator + Hugo's DNS click): A record `livit` → 179.237.99.47 (Infomaniak, TTL 300); cert issued standalone then renewal switched to webroot `/home/debian/quizzlivit/certbot/www` with a reload hook; profile-gated nginx edge in the quizz compose stack serves 80/443 while la-chatte-a-dede-2 is stopped (retire + move vhost procedure in deploy/SECRETS.md). Verified live: https 200 + http 301 + SPA served.
- Deviation from the settled contract: the edge is a quizz-livit Compose service (`profile: edge`), not a vhost in la-chatte's nginx — AD-1's premise (existing nginx edge running) was factually stale, Hugo chose the edge option 2026-12-07.

- Decision: 2026-12-07 (at Hugo's delegation) — the vhost is a new conf file beside la-chatte-a-dede-2's existing nginx config, never a modification of its server blocks (AD-1: nothing existing gets taken down).
- Decision: 2026-12-07 (at Hugo's delegation) — story is hitl for the DNS step only; nginx + certbot are SSH-executable steps documented in deploy/SECRETS.md.
- Assumption: DNS propagation is quick enough that this story completes before the Wednesday rehearsal (spine timeline).
