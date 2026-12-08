import { expect, test, type APIRequestContext, type BrowserContext, type Page } from '@playwright/test';
import { endGame, loginAdmin, seedQuiz } from './helpers';

/**
 * The 2026-12-08 prod incident, replayed end to end: the host screen is dead
 * when the 15 s window elapses — the server reveals by itself, the phones
 * resync (countdown back on reload, reveal without host action), and a fresh
 * admin tab takes the control back. One question, one player, no advances:
 * everything here rides the server's own clock.
 */

let api: APIRequestContext;
const contexts: BrowserContext[] = [];

test.beforeAll(async ({ browser }) => {
  const apiContext = await browser.newContext();
  contexts.push(apiContext);
  api = apiContext.request;
  await loginAdmin(api);
});

test.afterAll(async () => {
  // Leave no open game behind: the next file (and a rerun) starts clean.
  await endGame(api);
  await Promise.all(contexts.map((context) => context.close()));
});

/** Joins one player from their phone: name + one avatar tap, one pass. */
async function join(page: Page, name: string, avatar: number): Promise<void> {
  await page.goto('/play');
  await page.getByLabel('Ton pseudo').fill(name);
  await page.getByRole('button', { name: `Avatar ${avatar}`, exact: true }).click();
  await page.getByRole('button', { name: 'C’est parti' }).click();
  await expect(page.getByText(name)).toBeVisible();
}

test('la fenêtre échue est révélée par le serveur, un nouvel onglet admin reprend la main', async ({ browser }) => {
  test.setTimeout(60_000);
  const quizId = await seedQuiz(api, 'Incident', [
    { text: 'La question du crash', choices: ['A', 'B', 'C', 'D'], correct: 0 },
  ]);
  const created = await api.post('/api/host/game', { data: { quiz_id: quizId } });
  expect(created.ok()).toBeTruthy();

  // The phone is in the room; the host tab is dead by construction — none is
  // ever opened before the reveal.
  const phoneContext = await browser.newContext();
  contexts.push(phoneContext);
  const phone = await phoneContext.newPage();
  await join(phone, 'Léa', 1);
  const started = await api.post('/api/host/game/start');
  expect(started.ok()).toBeTruthy();
  await expect(phone.getByText('La question du crash')).toBeVisible();

  // No host advance anywhere: the 15 s window elapses and the SERVER reveals —
  // the phone lands on the honest missed path without any client driving it.
  await expect(phone.getByText('Pas de réponse — 0 pt')).toBeVisible({ timeout: 20_000 });

  // A fresh admin tab (the session is the credential) takes the control back:
  // the stage shows the reveal, and Enchaîner chains to standings and podium.
  const adminContext = await browser.newContext({ storageState: await api.storageState() });
  contexts.push(adminContext);
  const admin = await adminContext.newPage();
  await admin.goto('/host');
  await expect(admin.getByRole('button', { name: 'Enchaîner' })).toBeVisible();
  await admin.getByRole('button', { name: 'Enchaîner' }).click();
  await expect(admin.getByText('Scores')).toBeVisible();
  await admin.getByRole('button', { name: 'Enchaîner' }).click();
  await expect(admin.getByText('Bravo !')).toBeVisible();
});

test('un téléphone qui recharge en pleine question retrouve son compte à rebours', async ({ browser }) => {
  const quizId = await seedQuiz(api, 'Recharge', [
    { text: 'La question du reload', choices: ['A', 'B', 'C', 'D'], correct: 2 },
  ]);
  const created = await api.post('/api/host/game', { data: { quiz_id: quizId } });
  expect(created.ok()).toBeTruthy();

  const phoneContext = await browser.newContext();
  contexts.push(phoneContext);
  const phone = await phoneContext.newPage();
  await join(phone, 'Marc', 2);
  const started = await api.post('/api/host/game/start');
  expect(started.ok()).toBeTruthy();
  await expect(phone.getByText('La question du reload')).toBeVisible();
  await expect(phone.getByRole('timer')).toBeVisible();

  // The reload is a fresh stream: the connect replay carries the window back.
  await phone.reload();
  await expect(phone.getByText('La question du reload')).toBeVisible();
  await expect(phone.getByRole('timer')).toBeVisible();
});
