import { expect, test, type BrowserContext, type APIRequestContext, type Page } from '@playwright/test';
import { TINY_PNG, endGame, loginAdmin, seedQuiz } from './helpers';

/**
 * E02 — the player's phone: the French no-game screen, the one-pass join,
 * the localStorage UUID (nothing retyped on reload), the lobby preload
 * (En attente… → Prêt), and drop recovery with the « Reconnexion… » overlay.
 */

let api: APIRequestContext;
let playerContext: BrowserContext;
let player: Page;
let hostToken = '';
let playerUuid = '';
const contexts: BrowserContext[] = [];

test.beforeAll(async ({ browser }) => {
  const apiContext = await browser.newContext();
  contexts.push(apiContext);
  api = apiContext.request;
  await loginAdmin(api);
  playerContext = await browser.newContext();
  contexts.push(playerContext);
  player = await playerContext.newPage();
});

// Chrome caps live connections per host at 6 — every SSE stream counts, and
// with workers:1 the browser is shared across files. Close everything so the
// next file's streams don't starve.
test.afterAll(async () => {
  // Leave no open game behind — the next file (and a rerun) starts clean.
  if (hostToken) await endGame(api, hostToken); // while `api` is still open
  await Promise.all(contexts.map((context) => context.close()));
});

test('aucune partie ouverte — l’écran français avec Réessayer', async ({ page }) => {
  await page.goto('/play');
  await expect(page.getByText(/Aucune partie n’est ouverte pour l’instant/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Réessayer' })).toBeVisible();
});

test('rejoindre en une passe — uuid en localStorage, badge Prêt après le préchargement', async () => {
  const quizId = await seedQuiz(api, 'Quiz Lobby', [
    { text: 'Q1 lobby', choices: ['A', 'B', 'C', 'D'], correct: 0, photo: TINY_PNG },
    { text: 'Q2 lobby', choices: ['A', 'B', 'C', 'D'], correct: 1 },
  ]);
  const created = await api.post('/api/host/game', { data: { quiz_id: quizId } });
  hostToken = ((await created.json()) as { host_token: string }).host_token;

  // Delay the ready report so the honest « En attente… » state is observable.
  await playerContext.route('**/api/players/me/ready', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 700));
    await route.continue();
  });

  await player.goto('/play');
  playerUuid = await player.evaluate(() => localStorage.getItem('livit:player-uuid') ?? '');
  expect(playerUuid).toMatch(/^[0-9a-f-]{36}$/);

  await player.getByLabel('Ton pseudo').fill('Léa');
  await player.getByRole('button', { name: 'Avatar 1', exact: true }).click();
  await player.getByRole('button', { name: 'C’est parti' }).click();

  await expect(player.getByText('Léa')).toBeVisible(); // seated, roster row shows
  await expect(player.getByText('En attente…')).toBeVisible();
  await expect(player.getByText('Prêt')).toBeVisible({ timeout: 10_000 });
});

test('recharger remet dans le lobby sans rien retaper (uuid réutilisé)', async () => {
  await player.reload();
  await expect(player.getByText('Léa')).toBeVisible();
  await expect(player.getByLabel('Ton pseudo')).toHaveCount(0);
  expect(await player.evaluate(() => localStorage.getItem('livit:player-uuid'))).toBe(playerUuid);
  await expect(player.getByText('Prêt')).toBeVisible();
});

test('flux SSE coupé — « Reconnexion… » puis retour à la normale avec resync', async () => {
  await playerContext.route('**/api/stream*', (route) => route.abort());
  await player.reload();
  await expect(player.getByText('Reconnexion…')).toBeVisible({ timeout: 10_000 });

  await playerContext.unroute('**/api/stream*');
  // EventSource retries on its own; the overlay dismisses and the lobby resyncs.
  await expect(player.getByText('Reconnexion…')).toBeHidden({ timeout: 15_000 });
  await expect(player.getByText('Léa')).toBeVisible();
  await expect(player.getByText('Prêt')).toBeVisible();
});
