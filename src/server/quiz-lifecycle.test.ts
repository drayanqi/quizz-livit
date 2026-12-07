import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildApp } from './app.ts';

const PASSWORD = 'mot-de-passe-soiree';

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

/** Adds a question and returns the created row. */
async function addQuestion(
  app: Ctx['app'],
  cookie: string,
  quizId: number,
  payload: object,
  photo?: { data: Buffer },
): Promise<{ id: number; position: number; text: string; has_photo: boolean }> {
  let res: Awaited<ReturnType<typeof postQuestion>>;
  if (photo) {
    const body = multipart(
      {
        text: String((payload as { text: string }).text),
        choice_0: 'A',
        choice_1: 'B',
        choice_2: 'C',
        choice_3: 'D',
        correct: '0',
      },
      photo,
    );
    res = await app.inject({
      method: 'POST',
      url: `/admin/quizzes/${quizId}/questions`,
      headers: { cookie, ...body.headers },
      payload: body.payload,
    });
  } else {
    res = await postQuestion(app, cookie, quizId, payload);
  }
  assert.equal(res.statusCode, 201);
  return res.json();
}

const listQuestions = async (app: Ctx['app'], cookie: string, quizId: number) => {
  const res = await app.inject({
    method: 'GET',
    url: `/admin/quizzes/${quizId}/questions`,
    headers: { cookie },
  });
  assert.equal(res.statusCode, 200);
  return res.json() as Promise<
    {
      id: number;
      position: number;
      text: string;
      has_photo: boolean;
      choices: { position: number; text: string; is_correct: boolean }[];
    }[]
  >;
};

test('renaming a quiz updates the list (E01-REQ-05)', async () => {
  await withApp(async ({ app }) => {
    const cookie = await sessionCookie(app);
    const quizId = await createQuiz(app, cookie, 'Ancien nom');
    const before = await app.inject({
      method: 'GET',
      url: '/admin/quizzes',
      headers: { cookie },
    });

    const renamed = await app.inject({
      method: 'PATCH',
      url: `/admin/quizzes/${quizId}`,
      headers: { cookie },
      payload: { name: '  Nouveau nom  ' },
    });
    assert.equal(renamed.statusCode, 200);
    const quiz = renamed.json();
    assert.equal(quiz.name, 'Nouveau nom', 'the name is trimmed');
    assert.equal(quiz.created_at, before.json()[0].created_at, 'created_at is untouched');
    assert.match(quiz.updated_at, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/);

    const list = await app.inject({
      method: 'GET',
      url: '/admin/quizzes',
      headers: { cookie },
    });
    assert.deepEqual(
      list.json().map((q: { name: string }) => q.name),
      ['Nouveau nom'],
    );

    for (const name of ['', '   ']) {
      const blank = await app.inject({
        method: 'PATCH',
        url: `/admin/quizzes/${quizId}`,
        headers: { cookie },
        payload: { name },
      });
      assert.equal(blank.statusCode, 400);
      assert.equal(blank.json().error.code, 'INVALID_NAME');
    }

    const unknown = await app.inject({
      method: 'PATCH',
      url: '/admin/quizzes/9999',
      headers: { cookie },
      payload: { name: 'Fantôme' },
    });
    assert.equal(unknown.statusCode, 404);
    assert.equal(unknown.json().error.code, 'NOT_FOUND');
  });
});

test('duplicating copies questions with photos, marks and order, named « Copie de … » (E01-REQ-06)', async () => {
  await withApp(async ({ app }) => {
    const cookie = await sessionCookie(app);
    const quizId = await createQuiz(app, cookie, 'Quiz de la soirée');
    const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 0x07)]);
    const withPhoto = await addQuestion(
      app,
      cookie,
      quizId,
      questionPayload({ text: 'Qui est sur la photo ?', correct: 2 }),
      { data: jpeg },
    );
    await addQuestion(app, cookie, quizId, questionPayload({ text: 'Deuxième ?', correct: 1 }));
    await addQuestion(app, cookie, quizId, questionPayload({ text: 'Troisième ?', correct: 3 }));
    const source = await listQuestions(app, cookie, quizId);
    assert.equal(source.length, 3);

    const duplicated = await app.inject({
      method: 'POST',
      url: `/admin/quizzes/${quizId}/duplicate`,
      headers: { cookie },
    });
    assert.equal(duplicated.statusCode, 201);
    const copy = duplicated.json();
    assert.equal(copy.name, 'Copie de Quiz de la soirée');
    assert.notEqual(copy.id, quizId);
    assert.match(copy.created_at, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/);

    const copied = await listQuestions(app, cookie, copy.id);
    assert.equal(copied.length, source.length, 'every question is copied');
    assert.deepEqual(
      copied.map((q) => [q.position, q.text, q.has_photo]),
      source.map((q) => [q.position, q.text, q.has_photo]),
      'order, texts and photo presence match',
    );
    assert.deepEqual(
      copied.map((q) => q.choices.map((c) => [c.position, c.text, c.is_correct])),
      source.map((q) => q.choices.map((c) => [c.position, c.text, c.is_correct])),
      'choice order and correct marks match',
    );

    const copiedPhoto = copied.find((q) => q.has_photo);
    assert.ok(copiedPhoto, 'the photo question is in the copy');
    assert.notEqual(copiedPhoto.id, withPhoto.id, 'the copy holds new rows, not references');
    const media = await app.inject({ method: 'GET', url: `/media/photos/${copiedPhoto.id}` });
    assert.equal(media.statusCode, 200);
    assert.deepEqual(media.rawPayload, jpeg, 'the photo bytes are copied');

    const sourceStill = await listQuestions(app, cookie, quizId);
    assert.equal(sourceStill.length, 3, 'the source quiz is untouched');
    const sourceMedia = await app.inject({
      method: 'GET',
      url: `/media/photos/${withPhoto.id}`,
    });
    assert.equal(sourceMedia.statusCode, 200);

    const list = await app.inject({ method: 'GET', url: '/admin/quizzes', headers: { cookie } });
    assert.deepEqual(
      list.json().map((q: { name: string }) => q.name),
      ['Copie de Quiz de la soirée', 'Quiz de la soirée'],
      'the list shows the copy (newest first)',
    );

    const empty = await createQuiz(app, cookie, 'Vide');
    const emptyCopy = await app.inject({
      method: 'POST',
      url: `/admin/quizzes/${empty}/duplicate`,
      headers: { cookie },
    });
    assert.equal(emptyCopy.statusCode, 201);
    assert.deepEqual(await listQuestions(app, cookie, emptyCopy.json().id), []);

    const unknown = await app.inject({
      method: 'POST',
      url: '/admin/quizzes/9999/duplicate',
      headers: { cookie },
    });
    assert.equal(unknown.statusCode, 404);
  });
});

test('deleting a quiz removes it with its questions, choices and photos (E01-REQ-08)', async () => {
  await withApp(async ({ app }) => {
    const cookie = await sessionCookie(app);
    const doomed = await createQuiz(app, cookie, 'À supprimer');
    const survivor = await createQuiz(app, cookie, 'Qui reste');
    const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(8, 0x02)]);
    const photoQuestion = await addQuestion(
      app,
      cookie,
      doomed,
      questionPayload({ text: 'Avec photo' }),
      { data: jpeg },
    );
    await addQuestion(app, cookie, doomed, questionPayload({ text: 'Sans photo' }));
    await addQuestion(app, cookie, survivor, questionPayload({ text: 'Je reste' }));

    const deleted = await app.inject({
      method: 'DELETE',
      url: `/admin/quizzes/${doomed}`,
      headers: { cookie },
    });
    assert.equal(deleted.statusCode, 204);

    const list = await app.inject({ method: 'GET', url: '/admin/quizzes', headers: { cookie } });
    assert.deepEqual(
      list.json().map((q: { id: number }) => q.id),
      [survivor],
      'the list shows what survives',
    );
    const gone = await app.inject({
      method: 'GET',
      url: `/admin/quizzes/${doomed}/questions`,
      headers: { cookie },
    });
    assert.equal(gone.statusCode, 404);
    const media = await app.inject({ method: 'GET', url: `/media/photos/${photoQuestion.id}` });
    assert.equal(media.statusCode, 404, 'the photo goes with the quiz');

    const survivorsQuestions = await listQuestions(app, cookie, survivor);
    assert.deepEqual(
      survivorsQuestions.map((q) => q.text),
      ['Je reste'],
    );

    const again = await app.inject({
      method: 'DELETE',
      url: `/admin/quizzes/${doomed}`,
      headers: { cookie },
    });
    assert.equal(again.statusCode, 404);
  });
});

test('reorder applies the submitted order at once, densely renumbered (E01-REQ-16)', async () => {
  await withApp(async ({ app }) => {
    const cookie = await sessionCookie(app);
    const quizId = await createQuiz(app, cookie);
    for (const text of ['Un', 'Deux', 'Trois']) {
      await addQuestion(app, cookie, quizId, questionPayload({ text }));
    }
    const before = await listQuestions(app, cookie, quizId);
    const idOf = (text: string) => before.find((q) => q.text === text)!.id;

    const reordered = await app.inject({
      method: 'POST',
      url: `/admin/quizzes/${quizId}/reorder`,
      headers: { cookie },
      payload: { question_ids: [idOf('Trois'), idOf('Un'), idOf('Deux')] },
    });
    assert.equal(reordered.statusCode, 204);

    const after = await listQuestions(app, cookie, quizId);
    assert.deepEqual(
      after.map((q) => [q.position, q.text]),
      [[1, 'Trois'], [2, 'Un'], [3, 'Deux']],
      'the new order is saved in one call, positions dense 1-based',
    );

    const emptyQuiz = await createQuiz(app, cookie, 'Vide');
    const emptyReorder = await app.inject({
      method: 'POST',
      url: `/admin/quizzes/${emptyQuiz}/reorder`,
      headers: { cookie },
      payload: { question_ids: [] },
    });
    assert.equal(emptyReorder.statusCode, 204, 'an empty quiz reorders to itself');

    const unknown = await app.inject({
      method: 'POST',
      url: '/admin/quizzes/9999/reorder',
      headers: { cookie },
      payload: { question_ids: [] },
    });
    assert.equal(unknown.statusCode, 404);
  });
});

test('reorder refuses an incomplete or id-broken payload (E01-REQ-16)', async () => {
  await withApp(async ({ app }) => {
    const cookie = await sessionCookie(app);
    const quizId = await createQuiz(app, cookie);
    for (const text of ['Un', 'Deux', 'Trois']) {
      await addQuestion(app, cookie, quizId, questionPayload({ text }));
    }
    const otherQuiz = await createQuiz(app, cookie, 'Autre');
    const foreignId = (await addQuestion(app, cookie, otherQuiz, questionPayload())).id;
    const before = await listQuestions(app, cookie, quizId);
    const ids = before.map((q) => q.id);

    const broken: unknown[] = [
      'nope',
      ids.slice(0, 2),
      [ids[0], ids[0], ids[1]],
      [ids[0], ids[1], foreignId],
      ['1', ids[1], ids[2]],
      [],
      [ids[0], ids[1], ids[2], 4],
    ];
    for (const question_ids of broken) {
      const res = await app.inject({
        method: 'POST',
        url: `/admin/quizzes/${quizId}/reorder`,
        headers: { cookie },
        payload: { question_ids },
      });
      assert.equal(res.statusCode, 400, `payload ${JSON.stringify(question_ids)} must be refused`);
      assert.equal(res.json().error.code, 'INVALID_ORDER');
    }

    const after = await listQuestions(app, cookie, quizId);
    assert.deepEqual(
      after.map((q) => [q.position, q.text]),
      [[1, 'Un'], [2, 'Deux'], [3, 'Trois']],
      'refused calls change nothing',
    );
  });
});

test('rename, duplicate, delete and reorder respect the auth boundary', async () => {
  await withApp(async ({ app }) => {
    const cookie = await sessionCookie(app);
    const quizId = await createQuiz(app, cookie);

    const rename = await app.inject({
      method: 'PATCH',
      url: `/admin/quizzes/${quizId}`,
      payload: { name: 'Pirate' },
    });
    assert.equal(rename.statusCode, 401);
    assert.equal(rename.json().error.code, 'UNAUTHORIZED');

    const duplicate = await app.inject({
      method: 'POST',
      url: `/admin/quizzes/${quizId}/duplicate`,
    });
    assert.equal(duplicate.statusCode, 401);

    const reorder = await app.inject({
      method: 'POST',
      url: `/admin/quizzes/${quizId}/reorder`,
      payload: { question_ids: [] },
    });
    assert.equal(reorder.statusCode, 401);

    const remove = await app.inject({
      method: 'DELETE',
      url: `/admin/quizzes/${quizId}`,
    });
    assert.equal(remove.statusCode, 401);

    const list = await app.inject({ method: 'GET', url: '/admin/quizzes', headers: { cookie } });
    assert.equal(list.json().length, 1, 'nothing was mutated by the refused calls');
  });
});
