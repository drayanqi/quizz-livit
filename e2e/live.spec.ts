import { expect, test, type APIRequestContext, type BrowserContext, type Page } from '@playwright/test';
import { TINY_PNG, endGame, loginAdmin, seedQuiz } from './helpers';

/**
 * E03/E04 — the whole live loop with three players on separate contexts:
 * host setup (QR, roster), start warning with a not-ready player, answers
 * (fast / slower-wrong / missed), personal reveals, standings, podium with
 * ranks, per-player recap, podium reload resync and relaunch.
 *
 * No test ever waits the 15 s window: every phase change is one host
 * « Question suivante » press, and the countdown is asserted visible only.
 */

let api: APIRequestContext;
let host: Page;
let p1: Page, p2: Page, p3: Page;
const contexts: BrowserContext[] = [];

const QUIZ = 'Grand Quiz du Soir';

/** Joins one player from their phone: name + one avatar tap, one pass. */
async function join(page: Page, name: string, avatar: number): Promise<void> {
  await page.goto('/play');
  await page.getByLabel('Ton pseudo').fill(name);
  await page.getByRole('button', { name: `Avatar ${avatar}`, exact: true }).click();
  await page.getByRole('button', { name: 'C’est parti' }).click();
  await expect(page.getByText(name)).toBeVisible();
}

/** p1 answers first, then p2 — the second waits until the first is recorded. */
async function answerRound(page1: Page, page2: Page, choice1: string, choice2: string): Promise<void> {
  await page1.locator('.play-tiles .tile').filter({ hasText: choice1 }).click();
  // The live counter proves the server recorded p1 before p2 taps (arrival order).
  await expect(page2.getByText('1/3 ont répondu')).toBeVisible();
  await page2.locator('.play-tiles .tile').filter({ hasText: choice2 }).click();
  await expect(page2.getByText('Réponse enregistrée')).toBeVisible();
}

test.beforeAll(async ({ browser }) => {
  const apiContext = await browser.newContext();
  contexts.push(apiContext);
  api = apiContext.request;
  await loginAdmin(api);
  await seedQuiz(api, QUIZ, [
    { text: 'Q1 — photo', choices: ['R1', 'R2', 'R3', 'R4'], correct: 0, photo: TINY_PNG },
    { text: 'Q2 — logo', choices: ['R1', 'R2', 'R3', 'R4'], correct: 0 },
    { text: 'Q3 — fin', choices: ['R1', 'R2', 'R3', 'R4'], correct: 0 },
  ]);

  // The admin session is the host credential (2026-12-08): the projected
  // laptop context carries the logged-in storageState straight into /host.
  const hostContext = await browser.newContext({ storageState: await api.storageState() });
  contexts.push(hostContext);
  host = await hostContext.newPage();

  for (const { name, avatar } of [
    { name: 'Léa', avatar: 1 },
    { name: 'Marc', avatar: 2 },
    { name: 'Zoé', avatar: 3 },
  ]) {
    const context = await browser.newContext();
    contexts.push(context);
    const page = await context.newPage();
    if (name === 'Zoé') {
      // Zoé never finishes loading: her ready report never lands, so the
      // host's start warning is deterministic.
      await context.route('**/api/players/me/ready', (route) => route.abort());
    }
    if (avatar === 1) p1 = page;
    else if (avatar === 2) p2 = page;
    else p3 = page;
  }
});

// Close the SSE-holding pages first: Chrome caps live connections per host at
// 6 and the browser is shared across files (workers:1).
test.afterAll(async () => {
  await endGame(api); // while `api` is still open
  await Promise.all(contexts.map((context) => context.close()));
});

test('le host crée la partie — QR géant vers /play et salon vide', async () => {
  await host.goto('/host');
  // An earlier file leaves its ended game projected — walk back to the picker.
  const nouvelle = host.getByRole('button', { name: 'Nouvelle partie' });
  if (await nouvelle.isVisible({ timeout: 3_000 }).catch(() => false)) await nouvelle.click();
  await expect(host.getByText('Choisis le quiz de la soirée')).toBeVisible();

  const pick = host.getByRole('button', { name: QUIZ });
  await expect(pick).toContainText('3 questions');
  await pick.click();

  await expect(host.getByText('Scannez pour rejoindre la partie')).toBeVisible();
  await expect(host.locator('img.qr')).toBeVisible();
  await expect(host.getByText('En attente des joueurs…')).toBeVisible();
});

test('trois joueurs rejoignent — le salon les affiche en direct', async () => {
  await join(p1, 'Léa', 1);
  await join(p2, 'Marc', 2);
  await join(p3, 'Zoé', 3);
  for (const name of ['Léa', 'Marc', 'Zoé']) {
    await expect(host.locator('.roster').getByText(name)).toBeVisible();
  }
});

test('lancer avec un joueur pas prêt — avertissement puis démarrage', async () => {
  await expect(host.getByText('2/3 prêts')).toBeVisible();
  await expect(host.locator('.roster .badge', { hasText: 'En attente…' })).toHaveCount(1);

  await host.getByRole('button', { name: 'Lancer', exact: true }).click();
  await expect(host.getByRole('alert')).toContainText('1 joueur n’a pas fini de charger.');
  await host.getByRole('button', { name: 'Lancer quand même' }).click();

  await expect(host.getByText('Question 1 / 3')).toBeVisible();
  await expect(host.getByRole('timer')).toBeVisible(); // bounded — the window is never waited
  await expect(host.locator('.live-tiles .tile')).toHaveCount(4);
  await expect(host.locator('.live-photo img')).toBeVisible(); // question photo
  await expect(p1.getByText('Question 1 / 3')).toBeVisible(); // phones follow on the stream
});

test('question 1 — réponses, verrou anti double-envoi et révélation personnelle', async () => {
  await p1.locator('.play-tiles .tile').filter({ hasText: 'R1' }).click();
  await expect(p1.getByText('Réponse enregistrée')).toBeVisible();
  // One tap, one POST: the tile locks at once and cannot be re-submitted.
  await expect(p1.locator('.play-tiles .tile').filter({ hasText: 'R1' })).toBeDisabled();

  await expect(p2.getByText('1/3 ont répondu')).toBeVisible();
  await p2.locator('.play-tiles .tile').filter({ hasText: 'R2' }).click(); // slower, wrong
  await expect(p2.getByText('Réponse enregistrée')).toBeVisible();

  await host.getByRole('button', { name: 'Question suivante' }).click();
  await expect(host.locator('.live-tiles .tile.correct').filter({ hasText: 'R1' })).toHaveCount(1);
  await expect(p1.locator('.result-banner')).toHaveText(/1er — \d+ pts/);
  await expect(p2.locator('.result-banner')).toHaveText('Raté — 0 pt');
  await expect(p3.locator('.result-banner')).toHaveText('Pas de réponse — 0 pt');
});

test('classement intermédiaire puis question suivante', async () => {
  await host.getByRole('button', { name: 'Question suivante' }).click();
  await expect(host.getByText('Scores')).toBeVisible();
  const standings = host.locator('.standings li');
  await expect(standings).toHaveCount(3);
  await expect(standings.nth(0)).toContainText('Léa');
  await expect(standings.nth(0)).toContainText(/pts/);
  await expect(standings.nth(1)).toContainText('Marc');
  await expect(standings.nth(1)).toContainText('0 pt');
  await expect(standings.nth(2)).toContainText('Zoé');
  await expect(standings.nth(2)).toContainText('0 pt');
  // The phones keep their personal reveal between questions.
  await expect(p1.locator('.result-banner')).toHaveText(/1er — \d+ pts/);

  await host.getByRole('button', { name: 'Question suivante' }).click();
  await expect(host.getByText('Question 2 / 3')).toBeVisible();
  await expect(p1.getByText('Question 2 / 3')).toBeVisible();
});

test('questions 2 et 3 — puis podium avec les rangs', async () => {
  await answerRound(p1, p2, 'R1', 'R1');
  await host.getByRole('button', { name: 'Question suivante' }).click();
  await expect(p1.locator('.result-banner')).toHaveText(/1er — \d+ pts/);
  await expect(p2.locator('.result-banner')).toHaveText(/2e — \d+ pts/);

  await host.getByRole('button', { name: 'Question suivante' }).click(); // standings
  await host.getByRole('button', { name: 'Question suivante' }).click(); // question 3
  await expect(host.getByText('Question 3 / 3')).toBeVisible();

  await answerRound(p1, p2, 'R1', 'R1');
  await host.getByRole('button', { name: 'Question suivante' }).click(); // reveal
  await expect(p3.locator('.result-banner')).toHaveText('Pas de réponse — 0 pt');

  await host.getByRole('button', { name: 'Question suivante' }).click(); // standings
  await host.getByRole('button', { name: 'Question suivante' }).click(); // podium
  await expect(host.getByText('Bravo !')).toBeVisible();
  const podium = host.locator('.podium .podium-step');
  await expect(podium).toHaveCount(3);
  await expect(podium.nth(0)).toContainText('Léa');
  await expect(podium.nth(0)).toContainText(/pts/);
  await expect(podium.nth(1)).toContainText('Marc');
  await expect(podium.nth(2)).toContainText('Zoé');

  await expect(p1.getByText('Tu as gagné !')).toBeVisible();
  await expect(p2.getByText('Tu termines 2e !')).toBeVisible();
  await expect(p3.getByText('Tu termines 3e !')).toBeVisible();
  await expect(p1.getByRole('button', { name: 'Voir mon récap' })).toBeVisible();
});

test('récap par joueur — bonne réponse, raté et pas de réponse', async () => {
  await p1.getByRole('button', { name: 'Voir mon récap' }).click();
  await expect(p1).toHaveURL(/\/play\/recap$/);
  await expect(p1.getByText(/Tu termines 1er — /)).toBeVisible();
  const cards1 = p1.locator('.recap-list .recap-card');
  await expect(cards1).toHaveCount(3);
  for (let i = 0; i < 3; i++) {
    await expect(cards1.nth(i).locator('.recap-result')).toHaveText(/Bonne réponse — 1er — \d+ pts/);
  }

  await p2.getByRole('button', { name: 'Voir mon récap' }).click();
  await expect(p2.getByText(/Tu termines 2e — /)).toBeVisible();
  const cards2 = p2.locator('.recap-list .recap-card');
  await expect(cards2).toHaveCount(3);
  await expect(cards2.nth(0).locator('.recap-result')).toHaveText('Raté — 0 pt'); // no rank without a correct answer
  await expect(cards2.nth(1).locator('.recap-result')).toHaveText(/Bonne réponse — 2e — \d+ pts/);
  await expect(cards2.nth(2).locator('.recap-result')).toHaveText(/Bonne réponse — 2e — \d+ pts/);

  await p3.getByRole('button', { name: 'Voir mon récap' }).click();
  await expect(p3.getByText('Tu termines 3e — 0 pt')).toBeVisible();
  const cards3 = p3.locator('.recap-list .recap-card');
  await expect(cards3).toHaveCount(3);
  for (let i = 0; i < 3; i++) {
    await expect(cards3.nth(i).locator('.recap-result')).toHaveText('Pas de réponse — 0 pt');
  }
});

test('recharger pendant le podium — le rang et le CTA se resynchronisent', async () => {
  await p1.goto('/play');
  await expect(p1.getByText('Tu as gagné !')).toBeVisible({ timeout: 10_000 });
  await expect(p1.getByRole('button', { name: 'Voir mon récap' })).toBeVisible();

  // The cyan standings button opens the dedicated full-ranking view.
  await p1.getByRole('button', { name: 'Voir le classement complet' }).click();
  await expect(p1).toHaveURL(/\/play\/standings$/);
  const standings = p1.locator('.standings-full li');
  await expect(standings).toHaveCount(3);
  await expect(standings.nth(0)).toContainText('Léa');
  await expect(standings.nth(1)).toContainText('Marc');
  await expect(standings.nth(2)).toContainText('Zoé');
});

test('relancer depuis le podium ouvre une nouvelle partie', async () => {
  await host.getByRole('button', { name: 'Nouvelle partie' }).click();
  await expect(host.getByText('Choisis le quiz de la soirée')).toBeVisible();
  await host.getByRole('button', { name: QUIZ }).click();
  await expect(host.getByText('Scannez pour rejoindre la partie')).toBeVisible();
});
