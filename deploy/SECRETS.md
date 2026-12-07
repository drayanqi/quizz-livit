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

## Public URL — livit.venanciohugo.fr (done 2026-12-07, story E02-2.2)

The app is reachable on the VPS at `127.0.0.1:3210`; a profile-gated nginx
edge terminates 80/443 for `livit.venanciohugo.fr` while la-chatte-a-dede-2
is stopped:

```sh
# on the VPS
docker compose --project-directory /home/debian/quizzlivit/deploy --profile edge up -d
```

- DNS: A record `livit` → 179.237.99.47 (Infomaniak manager, TTL 300).
- Certificate: `sudo certbot certonly --standalone -d livit.venanciohugo.fr`
  (port 80 was free at issuance), then the renewal conf was switched to
  webroot `/home/debian/quizzlivit/certbot/www` so renewals work through the
  running edge; a renewal deploy hook reloads the edge nginx.
- **When la-chatte-a-dede-2 comes back**: it owns 80/443 — first move the
  livit vhost pair from `deploy/nginx-edge.conf` into its default.conf, then
  retire this edge: `docker compose --profile edge down`.
