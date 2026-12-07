# CI/CD secrets and one-time VPS setup

## Required GitHub secrets (repo drayanqi/quizz-livit)

The deploy job fails until these three exist:

```sh
gh secret set VPS_HOST     # venanciohugo.fr (or its IP: 179.237.99.47)
gh secret set VPS_USER     # debian
gh secret set VPS_SSH_KEY  # private key matching a key authorized on the VPS
                           # (Hugo's ~/.ssh/id_rsa_vps works)
```

## Optional secrets

- `ADMIN_PASSWORD` — already standing in `/home/debian/quizzlivit/deploy/.env`
  on the VPS (source of truth). Set it as a secret only if you want CI to
  rotate it on every deploy.
- `GHCR_PAT` — not needed as long as the `ghcr.io/drayanqi/quizz-livit/app`
  package is PUBLIC (like la-chatte-a-dede-2's packages — anonymous pull).
  After the first successful build, either flip the package to public in the
  GitHub UI (Packages → quizz-livit/app → Package settings → Change
  visibility), or set `GHCR_PAT` with a classic PAT that has `read:packages`.

## VPS state (already done, 2026-12-07)

- `/home/debian/quizzlivit/deploy/.env` — ADMIN_PASSWORD generated + IMAGE_TAG
  (chmod 600). The deploy job recreates it from the template only if missing.
- The deploy job's first ssh step also runs `mkdir -p` on that path, so a
  fresh VPS is covered too.

## Public URL — livit.venanciohugo.fr (E02 territory, not blocking CI deploys)

The app is reachable on the VPS at `127.0.0.1:3210` from the first deploy.
Exposing the public URL is a one-time, cross-project change owned by
epic-player-join (initiative touch point):

1. DNS: add an A record `livit.venanciohugo.fr` → 179.237.99.47.
2. nginx: add a `server_name livit.venanciohugo.fr` pair (80 → ACME webroot +
   redirect, 443 → proxy_pass `http://127.0.0.1:3210`) in la-chatte-a-dede-2's
   nginx config, following its existing default.conf shape. The SSE route must
   set `proxy_buffering off;` (AD-3).
3. Certificate: `certbot certonly --webroot -w /home/debian/lachatadede/certbot/www
   -d livit.venanciohugo.fr` on the host; the existing renewal hook reloads
   that nginx. (Today la-chatte-a-dede-2 is stopped on the VPS — ports 80/443
   are free; the quizz stack deliberately does NOT bind them, per AD-1.)
