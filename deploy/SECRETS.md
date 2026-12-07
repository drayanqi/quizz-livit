# CI/CD secrets and one-time VPS setup

## GitHub secrets (repo drayanqi/quizz-livit)

Set these once — the deploy job fails until they exist:

```sh
gh secret set VPS_HOST        # venanciohugo.fr (or its IP: 179.237.99.47)
gh secret set VPS_USER        # debian
gh secret set VPS_SSH_KEY     # the private key whose public key is on the VPS
gh secret set GHCR_PAT        # a classic PAT with read:packages — the same
                              # one la-chatte-a-dede-2's deploy uses works
gh secret set ADMIN_PASSWORD  # the quiz shared password, generated once,
                              # never in the tree (contract.yaml, admin_auth)
```

## One-time VPS state (idempotent; the deploy job assumes it)

```sh
ssh debian@venanciohugo.fr mkdir -p /home/debian/quizzlivit/deploy
```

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
   that nginx.
