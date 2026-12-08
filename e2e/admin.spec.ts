import { expect, test, type APIRequestContext, type BrowserContext, type Page } from '@playwright/test';
import {
  ADMIN_PASSWORD,
  OVERSIZED_PNG,
  TINY_PNG,
  endGame,
  loginAdmin,
  seedQuiz,
} from './helpers';

/**
 * E01 — admin area through the UI: the gate, the quiz list (create, rename,
 * duplicate, delete, « Jouer ») and the question editor (add/edit/delete,
 * photo with size refusal, preview, HTML5 drag-and-drop reorder).
 *
 * Seeding goes through the admin API (fast); the UI is exercised where the UI
 * IS the feature. The session is logged in once in beforeAll and shared via
 * storageState — the login throttle (10/min) must stay reserved for the two
 * gate tests.
 */

let api: APIRequestContext;
let ui: Page;
const contexts: BrowserContext[] = [];

test.beforeAll(async ({ browser }) => {
  const apiContext = await browser.newContext();
  contexts.push(apiContext);
  api = apiContext.request;
  await loginAdmin(api);
  const authed = await browser.newContext({ storageState: await api.storageState() });
  contexts.push(authed);
  ui = await authed.newPage();
});

// Chrome caps live connections per host at 6 — every SSE stream counts, and
// with workers:1 the browser is shared across files. Close everything so the
// next file's streams don't starve.
test.afterAll(async () => {
  await Promise.all(contexts.map((context) => context.close()));
});

/** Gate login through the UI — the exact path an admin types (gate tests only). */
async function loginViaGate(page: Page): Promise<void> {
  await page.goto('/admin');
  await page.getByLabel('Mot de passe').fill(ADMIN_PASSWORD);
  await page.getByRole('button', { name: 'Entrer' }).click();
  await expect(page.getByRole('heading', { name: 'Mes quiz' })).toBeVisible();
}

async function openEditor(name: string): Promise<void> {
  await ui.goto('/admin');
  await ui.getByRole('link', { name }).click();
  await expect(ui.getByRole('heading', { level: 1, name })).toBeVisible();
}

async function fillQuestion(
  text: string,
  choices: string[],
  correct: number,
): Promise<void> {
  await ui.getByLabel('Question').fill(text);
  for (const [i, choice] of choices.entries()) {
    await ui.getByLabel(`Réponse ${i + 1}`, { exact: true }).fill(choice);
  }
  const mark = ui.getByRole('button', { name: `Bonne réponse : réponse ${correct + 1}` });
  await mark.click();
  await expect(mark).toHaveAttribute('aria-pressed', 'true');
}

test('un mauvais mot de passe reste sur la porte avec l’erreur en français', async ({ page }) => {
  await page.goto('/admin');
  await page.getByLabel('Mot de passe').fill('mauvais mot de passe');
  await page.getByRole('button', { name: 'Entrer' }).click();
  await expect(page.getByRole('alert')).toHaveText('Mot de passe incorrect.');
  await expect(page.getByLabel('Mot de passe')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Mes quiz' })).toHaveCount(0);
});

test('la bonne ouverture affiche la liste des quiz', async ({ page }) => {
  await seedQuiz(api, 'Quiz Accueil', []);
  await loginViaGate(page);
  await expect(page.getByRole('link', { name: 'Quiz Accueil' })).toBeVisible();
});

test('créer un quiz ouvre son éditeur', async () => {
  await ui.goto('/admin');
  await ui.getByLabel('Nom du nouveau quiz').fill('Soirée Test');
  await ui.getByRole('button', { name: 'Créer' }).click();
  await expect(ui.getByRole('heading', { level: 1, name: 'Soirée Test' })).toBeVisible();
  await expect(ui.getByRole('heading', { name: 'Nouvelle question' })).toBeVisible();
});

test('ajouter une question sans photo — le logo LIVIT sert d’illustration', async () => {
  await seedQuiz(api, 'Quiz Logo', []);
  await openEditor('Quiz Logo');

  await fillQuestion('Capitale de la Belgique ?', ['Bruxelles', 'Liège', 'Anvers', 'Gand'], 0);
  // The preview renders exactly what players will see — logo when no photo.
  await ui.getByRole('button', { name: 'Aperçu joueur' }).click();
  const preview = ui.getByRole('region', { name: 'Aperçu joueur' });
  await expect(preview.locator('svg.livit-logo')).toBeVisible();
  await expect(preview).toContainText('Capitale de la Belgique ?');

  await ui.getByRole('button', { name: 'Ajouter la question' }).click();
  await expect(ui.getByRole('heading', { name: 'Questions (1)' })).toBeVisible();
  const row = ui.locator('.q-list .q-row');
  await expect(row).toHaveCount(1);
  await expect(row.locator('.q-text')).toHaveText('Capitale de la Belgique ?');
  await expect(row.locator('.q-thumb svg.livit-logo')).toBeVisible();
  await expect(row.locator('.q-thumb img')).toHaveCount(0);
});

test('ajouter une question avec photo — la vignette et l’aperçu montrent l’image', async () => {
  await seedQuiz(api, 'Quiz Photo', []);
  await openEditor('Quiz Photo');

  await ui.getByLabel('Photo (facultative)').setInputFiles({
    name: 'photo.png',
    mimeType: 'image/png',
    buffer: TINY_PNG,
  });
  await fillQuestion('Que voit-on sur l’image ?', ['Un pixel', 'Rien', 'Un chat', 'Un logo'], 0);
  await ui.getByRole('button', { name: 'Aperçu joueur' }).click();
  await expect(
    ui.getByRole('region', { name: 'Aperçu joueur' }).locator('.photo-frame img'),
  ).toBeVisible();

  await ui.getByRole('button', { name: 'Ajouter la question' }).click();
  const row = ui.locator('.q-list .q-row');
  await expect(row).toHaveCount(1);
  await expect(row.locator('.q-thumb img')).toHaveAttribute('src', /\/media\/photos\/\d+/);
});

test('modifier une question écrase le texte et la bonne réponse', async () => {
  await seedQuiz(api, 'Quiz Édition', [
    { text: 'Version initiale ?', choices: ['A', 'B', 'C', 'D'], correct: 0 },
  ]);
  await openEditor('Quiz Édition');

  await ui.getByRole('button', { name: 'Modifier' }).click();
  await expect(ui.getByRole('heading', { name: 'Modifier la question' })).toBeVisible();
  await expect(ui.getByLabel('Question')).toHaveValue('Version initiale ?');
  await fillQuestion('Question modifiée ?', ['W', 'X', 'Y', 'Z'], 2);
  await ui.getByRole('button', { name: 'Enregistrer' }).click();
  const row = ui.locator('.q-list .q-row');
  await expect(row).toHaveCount(1);
  await expect(row.locator('.q-text')).toHaveText('Question modifiée ?');
});

test('une photo de plus de 2 Mo est refusée en français, le texte saisi reste', async () => {
  await seedQuiz(api, 'Quiz Lourd', []);
  await openEditor('Quiz Lourd');

  await ui.getByLabel('Photo (facultative)').setInputFiles({
    name: 'grosse.png',
    mimeType: 'image/png',
    buffer: OVERSIZED_PNG,
  });
  await fillQuestion('Question avec photo trop lourde ?', ['A', 'B', 'C', 'D'], 0);
  await ui.getByRole('button', { name: 'Ajouter la question' }).click();

  await expect(ui.getByRole('alert')).toHaveText('Photo trop lourde (max 2 Mo)');
  await expect(ui.getByLabel('Question')).toHaveValue('Question avec photo trop lourde ?');
  await expect(ui.locator('.q-list .q-row')).toHaveCount(0);
});

test('réordonner par glisser-déposer HTML5 et persister l’ordre', async () => {
  await seedQuiz(api, 'Quiz Ordre', [
    { text: 'Alpha', choices: ['A', 'B', 'C', 'D'], correct: 0 },
    { text: 'Bravo', choices: ['A', 'B', 'C', 'D'], correct: 1 },
    { text: 'Charlie', choices: ['A', 'B', 'C', 'D'], correct: 2 },
  ]);
  await openEditor('Quiz Ordre');

  // Native HTML5 DnD: real mouse drags never fire dragstart — dispatch the
  // drag events with a shared DataTransfer (mousedown on the handle arms it).
  const rows = ui.locator('.q-list .q-row');
  const dataTransfer = await ui.evaluateHandle(() => new DataTransfer());
  await rows.nth(0).locator('.drag-handle').dispatchEvent('mousedown');
  await rows.nth(0).dispatchEvent('dragstart', { dataTransfer });
  await rows.nth(2).dispatchEvent('dragover', { dataTransfer });
  await rows.nth(2).dispatchEvent('drop', { dataTransfer });

  // Alpha dropped onto Charlie lands just before it → Bravo, Alpha, Charlie
  // (confirmed by the server).
  await expect(ui.locator('.q-list .q-row .q-text')).toHaveText(['Bravo', 'Alpha', 'Charlie']);
  await ui.reload();
  await expect(ui.locator('.q-list .q-row .q-text')).toHaveText(['Bravo', 'Alpha', 'Charlie']);
});

test('dupliquer un quiz produit « Copie de … » avec les mêmes questions', async () => {
  await seedQuiz(api, 'Origine', [
    { text: 'Avec photo', choices: ['A', 'B', 'C', 'D'], correct: 0, photo: TINY_PNG },
    { text: 'Sans photo', choices: ['A', 'B', 'C', 'D'], correct: 1 },
  ]);
  await ui.goto('/admin');

  await ui.getByRole('button', { name: 'Dupliquer Origine' }).click();
  const copyRow = ui.getByRole('link', { name: 'Copie de Origine' });
  await expect(copyRow).toBeVisible();

  await copyRow.click();
  await expect(ui.getByRole('heading', { name: 'Questions (2)' })).toBeVisible();
  const rows = ui.locator('.q-list .q-row');
  await expect(rows.nth(0).locator('.q-text')).toHaveText('Avec photo');
  await expect(rows.nth(0).locator('.q-thumb img')).toBeVisible(); // photo BLOB copied
  await expect(rows.nth(1).locator('.q-text')).toHaveText('Sans photo');
  await expect(rows.nth(1).locator('.q-thumb svg.livit-logo')).toBeVisible();
});

test('renommer un quiz met à jour la liste', async () => {
  await seedQuiz(api, 'Vieux Nom', []);
  await ui.goto('/admin');

  await ui.getByRole('button', { name: 'Renommer Vieux Nom' }).click();
  await expect(ui.getByLabel('Nouveau nom du quiz')).toHaveValue('Vieux Nom');
  await ui.getByLabel('Nouveau nom du quiz').fill('Nouveau Nom');
  await ui.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(ui.getByRole('link', { name: 'Nouveau Nom' })).toBeVisible();
  await expect(ui.getByRole('link', { name: 'Vieux Nom' })).toHaveCount(0);
});

test('supprimer un quiz demande confirmation en nommant le quiz et son nombre de questions', async () => {
  await seedQuiz(api, 'À Jeter', [
    { text: 'Q1', choices: ['A', 'B', 'C', 'D'], correct: 0 },
    { text: 'Q2', choices: ['A', 'B', 'C', 'D'], correct: 1 },
    { text: 'Q3', choices: ['A', 'B', 'C', 'D'], correct: 2 },
  ]);
  await ui.goto('/admin');

  await ui.getByRole('button', { name: 'Supprimer À Jeter' }).click();
  const dialog = ui.getByRole('alertdialog');
  await expect(dialog).toContainText('Supprimer ce quiz ?');
  await expect(dialog).toContainText('« À Jeter » et ses 3 questions seront définitivement supprimés.');
  await dialog.getByRole('button', { name: 'Annuler' }).click();
  await expect(ui.getByRole('link', { name: 'À Jeter' })).toBeVisible();

  await ui.getByRole('button', { name: 'Supprimer À Jeter' }).click();
  await dialog.getByRole('button', { name: 'Supprimer' }).click();
  await expect(ui.getByRole('link', { name: 'À Jeter' })).toHaveCount(0);
});

test('le bouton Jouer crée la partie et projette /host dans le même onglet', async () => {
  await seedQuiz(api, 'Jouable', [
    { text: 'La seule question', choices: ['A', 'B', 'C', 'D'], correct: 0 },
  ]);
  await ui.goto('/admin');

  await ui.getByRole('button', { name: 'Lancer Jouable' }).click();
  await expect(ui).toHaveURL(/\/host$/);
  await expect(ui.getByText('Scannez pour rejoindre la partie')).toBeVisible();
  await expect(ui.locator('img.qr')).toBeVisible();
  await expect(ui.getByText('En attente des joueurs…')).toBeVisible();
  await expect(ui.locator('img.qr')).toHaveAttribute('src', /^data:image\/png/);

  // The banner follows the open game across the admin pages.
  await ui.goto('/admin');
  await expect(ui.getByText('Une partie est en cours.')).toBeVisible();
  await ui.getByRole('button', { name: 'Reprendre' }).click();
  await expect(ui).toHaveURL(/\/host$/);

  // Leave no open game behind: the next file needs a clean slate (INV-4).
  await endGame(api);
});
