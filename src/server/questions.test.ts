import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildApp } from './app.ts';

const PASSWORD = 'mot-de-passe-soiree';
const TWO_MIB = 2 * 1024 * 1024;

interface Ctx {
  app: Awaited<ReturnType<typeof buildApp>>;
  dir: string;
}

/** Each test gets its own temp SQLite dir — fast, no polling, no shared state. */
async function withApp(fn: (ctx: Ctx) => Promise<void>): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), 'quizz-livit-test-'));
  const app = await buildApp({ dataDir: dir, adminPassword: PASSWORD, webDist: null });
  try {
    await fn({ app, dir });
  } finally {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  }
}

const login = (app: Ctx['app'], password: unknown) =>
  app.inject({ method: 'POST', url: '/admin/login', payload: { password } });

/** Logs in and returns the session cookie for authenticated calls. */
async function sessionCookie(app: Ctx['app']): Promise<string> {
  const res = await login(app, PASSWORD);
  assert.equal(res.statusCode, 200);
  return res.cookies.map((c) => `${c.name}=${c.value}`).join('; ');
}

/** Creates a quiz and returns its id. */
async function createQuiz(app: Ctx['app'], cookie: string, name = 'Quiz de la soirée'): Promise<number> {
  const res = await app.inject({
    method: 'POST',
    url: '/admin/quizzes',
    headers: { cookie },
    payload: { name },
  });
  assert.equal(res.statusCode, 201);
  return res.json().id;
}

const questionPayload = (overrides: object = {}) => ({
  text: 'Quelle équipe a gagné la finale ?',
  choices: ['Les bleus', 'Les rouges', 'Les verts', 'Les oranges'],
  correct: 1,
  ...overrides,
});

/** Builds a multipart body by hand — no form-data dependency for one helper. */
function multipart(
  fields: Record<string, string>,
  photo?: { data: Buffer },
): { headers: Record<string, string>; payload: Buffer } {
  const boundary = '----quizzlivit-test';
  const chunks: Buffer[] = [];
  for (const [name, value] of Object.entries(fields)) {
    chunks.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`,
      ),
    );
  }
  if (photo) {
    chunks.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="photo"; filename="photo.jpg"\r\nContent-Type: image/jpeg\r\n\r\n`,
      ),
    );
    chunks.push(photo.data);
    chunks.push(Buffer.from('\r\n'));
  }
  chunks.push(Buffer.from(`--${boundary}--\r\n`));
  return {
    headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
    payload: Buffer.concat(chunks),
  };
}

const postQuestion = (app: Ctx['app'], cookie: string, quizId: number, payload: object) =>
  app.inject({
    method: 'POST',
    url: `/admin/quizzes/${quizId}/questions`,
    headers: { cookie },
    payload,
  });

test('a complete question is stored with its 4 choices and correct mark (E01-REQ-09)', async () => {
  await withApp(async ({ app }) => {
    const cookie = await sessionCookie(app);
    const quizId = await createQuiz(app, cookie);

    const first = await postQuestion(app, cookie, quizId, questionPayload());
    assert.equal(first.statusCode, 201);
    const q1 = first.json();
    assert.equal(q1.position, 1);
    assert.equal(q1.has_photo, false);
    assert.equal(q1.choices.length, 4);
    assert.deepEqual(
      q1.choices.map((c: { is_correct: boolean }) => c.is_correct),
      [false, true, false, false],
    );
    assert.match(q1.created_at, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/);

    const second = await postQuestion(app, cookie, quizId, questionPayload({ text: 'Deuxième ?' }));
    assert.equal(second.statusCode, 201);
    assert.equal(second.json().position, 2, 'positions stay dense 1-based');

    const list = await app.inject({
      method: 'GET',
      url: `/admin/quizzes/${quizId}/questions`,
      headers: { cookie },
    });
    assert.equal(list.statusCode, 200);
    assert.deepEqual(
      list.json().map((q: { text: string }) => q.text),
      ['Quelle équipe a gagné la finale ?', 'Deuxième ?'],
    );
  });
});

test('a question with a photo is stored as a blob and served publicly (E01-REQ-09, INV-1)', async () => {
  await withApp(async ({ app }) => {
    const cookie = await sessionCookie(app);
    const quizId = await createQuiz(app, cookie);
    const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 0x07)]);
    const body = multipart(
      { text: 'Qui est sur la photo ?', choice_0: 'A', choice_1: 'B', choice_2: 'C', choice_3: 'D', correct: '0' },
      { data: jpeg },
    );

    const created = await app.inject({
      method: 'POST',
      url: `/admin/quizzes/${quizId}/questions`,
      headers: { cookie, ...body.headers },
      payload: body.payload,
    });
    assert.equal(created.statusCode, 201);
    const q = created.json();
    assert.equal(q.has_photo, true);

    // No cookie: photos are public for the lobby preload (INV-1).
    const media = await app.inject({ method: 'GET', url: `/media/photos/${q.id}` });
    assert.equal(media.statusCode, 200);
    assert.equal(media.headers['content-type'], 'image/jpeg');
    assert.deepEqual(media.rawPayload, jpeg);

    const png = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      Buffer.alloc(32, 0x01),
    ]);
    const bodyPng = multipart(
      { text: 'PNG ?', choice_0: 'A', choice_1: 'B', choice_2: 'C', choice_3: 'D', correct: '3' },
      { data: png },
    );
    const createdPng = await app.inject({
      method: 'POST',
      url: `/admin/quizzes/${quizId}/questions`,
      headers: { cookie, ...bodyPng.headers },
      payload: bodyPng.payload,
    });
    const mediaPng = await app.inject({
      method: 'GET',
      url: `/media/photos/${createdPng.json().id}`,
    });
    assert.equal(mediaPng.headers['content-type'], 'image/png');
  });
});

test('incomplete questions are refused with inline errors (E01-REQ-12, E01-REQ-10)', async () => {
  await withApp(async ({ app }) => {
    const cookie = await sessionCookie(app);
    const quizId = await createQuiz(app, cookie);

    const noText = await postQuestion(app, cookie, quizId, questionPayload({ text: '   ' }));
    assert.equal(noText.statusCode, 400);
    assert.equal(noText.json().error.code, 'INVALID_QUESTION');

    const blankChoice = await postQuestion(
      app,
      cookie,
      quizId,
      questionPayload({ choices: ['A', '', 'C', 'D'] }),
    );
    assert.equal(blankChoice.statusCode, 400);

    for (const choices of [['A', 'B', 'C'], ['A', 'B', 'C', 'D', 'E']]) {
      const wrongCount = await postQuestion(app, cookie, quizId, questionPayload({ choices }));
      assert.equal(wrongCount.statusCode, 400, 'not exactly 4 choices is refused');
      assert.equal(wrongCount.json().error.code, 'INVALID_QUESTION');
    }

    const list = await app.inject({
      method: 'GET',
      url: `/admin/quizzes/${quizId}/questions`,
      headers: { cookie },
    });
    assert.deepEqual(list.json(), [], 'nothing is stored by refused calls');
  });
});

test('a question without a correct mark is refused with the exact editor string (E01-REQ-11, INV-3)', async () => {
  await withApp(async ({ app }) => {
    const cookie = await sessionCookie(app);
    const quizId = await createQuiz(app, cookie);

    for (const correct of [undefined, null, 4, -1, 'oops']) {
      const res = await postQuestion(app, cookie, quizId, questionPayload({ correct }));
      assert.equal(res.statusCode, 400, `correct=${String(correct)} must be refused`);
      assert.equal(res.json().error.message, 'Marque la bonne réponse');
    }
  });
});

test('a photo over 2 Mo is refused, at the limit it passes (E01-REQ-14)', async () => {
  await withApp(async ({ app }) => {
    const cookie = await sessionCookie(app);
    const quizId = await createQuiz(app, cookie);
    const fields = {
      text: 'Photo lourde ?',
      choice_0: 'A',
      choice_1: 'B',
      choice_2: 'C',
      choice_3: 'D',
      correct: '2',
    };

    const tooHeavy = multipart(fields, { data: Buffer.alloc(TWO_MIB + 1, 0x61) });
    const refused = await app.inject({
      method: 'POST',
      url: `/admin/quizzes/${quizId}/questions`,
      headers: { cookie, ...tooHeavy.headers },
      payload: tooHeavy.payload,
    });
    assert.equal(refused.statusCode, 413);
    assert.equal(refused.json().error.message, 'Photo trop lourde (max 2 Mo)');

    const atLimit = multipart(fields, { data: Buffer.alloc(TWO_MIB, 0x61) });
    const accepted = await app.inject({
      method: 'POST',
      url: `/admin/quizzes/${quizId}/questions`,
      headers: { cookie, ...atLimit.headers },
      payload: atLimit.payload,
    });
    assert.equal(accepted.statusCode, 201);
    assert.equal(accepted.json().has_photo, true);
  });
});

test('the 101st question is refused (E01-REQ-15)', async () => {
  await withApp(async ({ app }) => {
    const cookie = await sessionCookie(app);
    const quizId = await createQuiz(app, cookie);
    for (let i = 1; i <= 100; i += 1) {
      const res = await postQuestion(app, cookie, quizId, questionPayload({ text: `Q${i}` }));
      assert.equal(res.statusCode, 201);
    }
    const res = await postQuestion(app, cookie, quizId, questionPayload({ text: 'Q101' }));
    assert.equal(res.statusCode, 400);
    assert.equal(res.json().error.code, 'QUESTION_LIMIT');
  });
});

test('updating a question rewrites text, choices and mark; multipart replaces the photo (E01-REQ-09)', async () => {
  await withApp(async ({ app }) => {
    const cookie = await sessionCookie(app);
    const quizId = await createQuiz(app, cookie);
    const created = await postQuestion(app, cookie, quizId, questionPayload());
    const questionId = created.json().id;

    const patched = await app.inject({
      method: 'PATCH',
      url: `/admin/quizzes/${quizId}/questions/${questionId}`,
      headers: { cookie },
      payload: questionPayload({ text: 'Corrigée ?', choices: ['U', 'V', 'W', 'X'], correct: 3 }),
    });
    assert.equal(patched.statusCode, 200);
    const q = patched.json();
    assert.equal(q.text, 'Corrigée ?');
    assert.deepEqual(
      q.choices.map((c: { text: string; is_correct: boolean }) => [c.text, c.is_correct]),
      [['U', false], ['V', false], ['W', false], ['X', true]],
    );
    assert.equal(q.has_photo, false, 'a JSON patch leaves the photo as-is');

    const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(16, 0x09)]);
    const withPhoto = multipart(
      { text: 'Corrigée ?', choice_0: 'U', choice_1: 'V', choice_2: 'W', choice_3: 'X', correct: '3' },
      { data: jpeg },
    );
    const patchedPhoto = await app.inject({
      method: 'PATCH',
      url: `/admin/quizzes/${quizId}/questions/${questionId}`,
      headers: { cookie, ...withPhoto.headers },
      payload: withPhoto.payload,
    });
    assert.equal(patchedPhoto.statusCode, 200);
    assert.equal(patchedPhoto.json().has_photo, true);

    const media = await app.inject({ method: 'GET', url: `/media/photos/${questionId}` });
    assert.equal(media.statusCode, 200);
    assert.deepEqual(media.rawPayload, jpeg);
  });
});

test('deleting a question removes it and its photo, positions stay dense (E01-REQ-18)', async () => {
  await withApp(async ({ app }) => {
    const cookie = await sessionCookie(app);
    const quizId = await createQuiz(app, cookie);
    const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(8, 0x02)]);
    const body = multipart(
      { text: 'À supprimer', choice_0: 'A', choice_1: 'B', choice_2: 'C', choice_3: 'D', correct: '1' },
      { data: jpeg },
    );
    const created = await app.inject({
      method: 'POST',
      url: `/admin/quizzes/${quizId}/questions`,
      headers: { cookie, ...body.headers },
      payload: body.payload,
    });
    const target = created.json();
    for (const text of ['Reste 1', 'Reste 2']) {
      await postQuestion(app, cookie, quizId, questionPayload({ text }));
    }

    const deleted = await app.inject({
      method: 'DELETE',
      url: `/admin/quizzes/${quizId}/questions/${target.id}`,
      headers: { cookie },
    });
    assert.equal(deleted.statusCode, 204);

    const media = await app.inject({ method: 'GET', url: `/media/photos/${target.id}` });
    assert.equal(media.statusCode, 404, 'the photo goes with the question');

    const list = await app.inject({
      method: 'GET',
      url: `/admin/quizzes/${quizId}/questions`,
      headers: { cookie },
    });
    assert.deepEqual(
      list.json().map((q: { position: number; text: string }) => [q.position, q.text]),
      [[1, 'Reste 1'], [2, 'Reste 2']],
      'positions are renumbered densely',
    );

    const gone = await app.inject({
      method: 'DELETE',
      url: `/admin/quizzes/${quizId}/questions/${target.id}`,
      headers: { cookie },
    });
    assert.equal(gone.statusCode, 404);
  });
});

test('media and question endpoints respect the auth boundary and 404s', async () => {
  await withApp(async ({ app }) => {
    const cookie = await sessionCookie(app);
    const quizId = await createQuiz(app, cookie);

    const unauth = await app.inject({
      method: 'POST',
      url: `/admin/quizzes/${quizId}/questions`,
      payload: questionPayload(),
    });
    assert.equal(unauth.statusCode, 401);
    assert.equal(unauth.json().error.code, 'UNAUTHORIZED');

    const listUnauth = await app.inject({ method: 'GET', url: `/admin/quizzes/${quizId}/questions` });
    assert.equal(listUnauth.statusCode, 401);

    const noPhoto = await postQuestion(app, cookie, quizId, questionPayload());
    const mediaNone = await app.inject({
      method: 'GET',
      url: `/media/photos/${noPhoto.json().id}`,
    });
    assert.equal(mediaNone.statusCode, 404);

    const mediaUnknown = await app.inject({ method: 'GET', url: '/media/photos/9999' });
    assert.equal(mediaUnknown.statusCode, 404);
    assert.equal(mediaUnknown.json().error.code, 'NOT_FOUND');

    const unknownQuiz = await app.inject({
      method: 'GET',
      url: '/admin/quizzes/9999/questions',
      headers: { cookie },
    });
    assert.equal(unknownQuiz.statusCode, 404);

    const wrongQuiz = await app.inject({
      method: 'DELETE',
      url: `/admin/quizzes/9999/questions/${noPhoto.json().id}`,
      headers: { cookie },
    });
    assert.equal(wrongQuiz.statusCode, 404);
  });
});
