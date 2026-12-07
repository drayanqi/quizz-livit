import type { APIRequestContext, Page } from '@playwright/test';

/** Shared harness constants — the single source for config and specs. */
export const BASE_URL = 'http://localhost:3291';
export const ADMIN_PASSWORD = 'e2e-admin-password';

/** A tiny valid PNG (1×1 red) — enough for the upload path and /media serving. */
export const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

/** Over the 2 Mo server limit — content irrelevant, the refusal fires on size. */
export const OVERSIZED_PNG = Buffer.alloc(2 * 1024 * 1024 + 1024, 0x89);

/** Logs the admin session in; the cookie then lives in the request context. */
export async function loginAdmin(request: APIRequestContext): Promise<void> {
  const res = await request.post('/admin/login', { data: { password: ADMIN_PASSWORD } });
  if (!res.ok()) throw new Error(`admin login failed: ${res.status()} ${await res.text()}`);
}

export interface SeedQuestion {
  text: string;
  choices: string[];
  correct: number;
  photo?: Buffer;
}

/**
 * Creates a quiz and its questions through the admin API (fast path — the UI
 * itself is covered in admin.spec.ts). Returns the quiz id.
 */
export async function seedQuiz(
  request: APIRequestContext,
  name: string,
  questions: SeedQuestion[],
): Promise<number> {
  const res = await request.post('/admin/quizzes', { data: { name } });
  if (!res.ok()) throw new Error(`quiz create failed: ${res.status()} ${await res.text()}`);
  const quiz = (await res.json()) as { id: number };
  for (const q of questions) {
    const body = q.photo
      ? {
          multipart: {
            text: q.text,
            choice_0: q.choices[0],
            choice_1: q.choices[1],
            choice_2: q.choices[2],
            choice_3: q.choices[3],
            correct: String(q.correct),
            photo: { name: 'photo.png', mimeType: 'image/png', buffer: q.photo },
          },
        }
      : { data: { text: q.text, choices: q.choices, correct: q.correct } };
    const r = await request.post(`/admin/quizzes/${quiz.id}/questions`, body);
    if (!r.ok()) throw new Error(`question create failed: ${r.status()} ${await r.text()}`);
  }
  return quiz.id;
}

/** The host token this tab holds (set by « Jouer » or the /host picker). */
export const hostTokenOf = (page: Page): Promise<string | null> =>
  page.evaluate(() => sessionStorage.getItem('livit:host-token'));

/**
 * Drives the latest game to `ended` (best effort, no wall-clock wait — each
 * advance is one machine step) so the next file starts with no open game.
 */
export async function endGame(request: APIRequestContext, token: string): Promise<void> {
  await request.post('/api/host/game/start', { data: { host_token: token } });
  for (let i = 0; i < 12; i++) {
    const view = (await (await request.get('/api/host/game')).json()) as { status: string };
    if (view.status === 'ended') return;
    await request.post('/api/host/game/advance', { data: { host_token: token } });
  }
  throw new Error('game did not reach `ended` within 12 advances');
}
