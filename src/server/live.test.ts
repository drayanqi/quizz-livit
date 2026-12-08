import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join as joinPath } from 'node:path';
import Database from 'better-sqlite3';
import { buildApp } from './app.ts';
import {
  QUESTION_DURATION_MS,
  type AnswerCountEvent,
  type GameSnapshot,
  type PodiumEvent,
  type PreloadQuiz,
  type QuestionOpenEvent,
  type RevealEvent,
  type RosterEvent,
  type StandingsEvent,
} from '../shared/types.ts';

const PASSWORD = 'mot-de-passe-soiree';
const UUID_A = '3fa85f64-5717-45c2-b3fc-2c963f66afa6';
const UUID_B = '6ec0bd7f-11c0-43da-975e-2a8ad9ebae0b';
const UUID_C = '08994f26-5b4a-4b9d-8a92-3a9c4f6b7c21';

// The admin session the host calls ride (2026-12-08: the admin is the host).
const SESSION_SID = 'test-session';
const hostCookies = { sid: SESSION_SID };
const hostHeaders = { accept: 'text/event-stream', cookie: `sid=${SESSION_SID}` };

interface Ctx {
  app: Awaited<ReturnType<typeof buildApp>>;
  dir: string;
}

function tempDir(prefix: string): string {
  return mkdtempSync(joinPath(tmpdir(), prefix));
}

/** One admin session row — direct INSERT: the login throttle caps at 10/min. */
function seedSession(dir: string): void {
  const db = new Database(joinPath(dir, 'quizz.db'));
  try {
    db.prepare('INSERT INTO session (sid, created_at) VALUES (?, ?)').run(
      SESSION_SID,
      new Date().toISOString(),
    );
  } finally {
    db.close();
  }
}

async function withApp(fn: (ctx: Ctx) => Promise<void>): Promise<void> {
  const dir = tempDir('quizz-livit-live-');
  const app = await buildApp({ dataDir: dir, adminPassword: PASSWORD, webDist: null });
  seedSession(dir);
  try {
    await fn({ app, dir });
  } finally {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Seeds a quiz with `questionCount` questions (correct = choice 1 of each). */
function seedQuiz(dir: string, questionCount: number, name = 'Quiz de la soirée'): number {
  const db = new Database(joinPath(dir, 'quizz.db'));
  try {
    const now = new Date().toISOString();
    const quiz = db
      .prepare('INSERT INTO quiz (name, created_at, updated_at) VALUES (?, ?, ?)')
      .run(name, now, now);
    const quizId = Number(quiz.lastInsertRowid);
    const insertQuestion = db.prepare(
      'INSERT INTO question (quiz_id, position, text, photo, created_at) VALUES (?, ?, ?, ?, ?)',
    );
    const insertChoice = db.prepare(
      'INSERT INTO choice (question_id, position, text, is_correct) VALUES (?, ?, ?, ?)',
    );
    for (let i = 1; i <= questionCount; i += 1) {
      const row = insertQuestion.run(quizId, i, `Question ${i}`, null, now);
      const questionId = Number(row.lastInsertRowid);
      for (let j = 1; j <= 4; j += 1) insertChoice.run(questionId, j, `Réponse ${j}`, j === 1 ? 1 : 0);
    }
    return quizId;
  } finally {
    db.close();
  }
}

const createGame = (app: Ctx['app'], quizId: number) =>
  app.inject({
    method: 'POST',
    url: '/api/host/game',
    payload: { quiz_id: quizId },
    cookies: hostCookies,
  });

const startGame = (app: Ctx['app']) =>
  app.inject({ method: 'POST', url: '/api/host/game/start', cookies: hostCookies });

const advance = (app: Ctx['app']) =>
  app.inject({ method: 'POST', url: '/api/host/game/advance', cookies: hostCookies });

const stopGame = (app: Ctx['app']) =>
  app.inject({ method: 'POST', url: '/api/host/game/stop', cookies: hostCookies });

const join = (app: Ctx['app'], uuid: string, name: string) =>
  app.inject({
    method: 'POST',
    url: '/api/join',
    payload: { player_uuid: uuid, name, avatar_id: 3 },
  });

const answer = (app: Ctx['app'], body: Record<string, unknown>) =>
  app.inject({ method: 'POST', url: '/api/answers', payload: body });

/** The correct choice id of question `position` (the test knows the seed layout). */
function correctChoiceAt(dir: string, position: number): number {
  const db = new Database(joinPath(dir, 'quizz.db'));
  try {
    const row = db
      .prepare(
        'SELECT c.id FROM choice c JOIN question q ON q.id = c.question_id WHERE q.position = ? AND c.is_correct = 1',
      )
      .get(position) as { id: number };
    return row.id;
  } finally {
    db.close();
  }
}

/** Any choice of question `position` by its seed order (2/3/4 are the wrong ones). */
function choiceAt(dir: string, questionPosition: number, choicePosition: number): number {
  const db = new Database(joinPath(dir, 'quizz.db'));
  try {
    const row = db
      .prepare(
        'SELECT c.id FROM choice c JOIN question q ON q.id = c.question_id WHERE q.position = ? AND c.position = ?',
      )
      .get(questionPosition, choicePosition) as { id: number };
    return row.id;
  } finally {
    db.close();
  }
}

function answerRows(dir: string) {
  const db = new Database(joinPath(dir, 'quizz.db'));
  try {
    return db
      .prepare(
        `SELECT question_id, participant_id, choice_id, answered_at, remaining_ms, points, position
         FROM answer ORDER BY id`,
      )
      .all() as {
      question_id: number;
      participant_id: number;
      choice_id: number;
      answered_at: string;
      remaining_ms: number;
      points: number;
      position: number;
    }[];
  } finally {
    db.close();
  }
}

function gameRow(dir: string) {
  const db = new Database(joinPath(dir, 'quizz.db'));
  try {
    return db
      .prepare(
        `SELECT id, quiz_id, status, phase, current_question_id,
                question_opened_at, question_reveal_at FROM game ORDER BY id DESC LIMIT 1`,
      )
      .get() as {
      id: number;
      quiz_id: number;
      status: string;
      phase: string;
      current_question_id: number | null;
      question_opened_at: string | null;
      question_reveal_at: string | null;
    };
  } finally {
    db.close();
  }
}

async function withServer(
  fn: (ctx: { app: Ctx['app']; base: string; dir: string }) => Promise<void>,
): Promise<void> {
  const dir = tempDir('quizz-livit-live-sse-');
  const app = await buildApp({ dataDir: dir, adminPassword: PASSWORD, webDist: null });
  seedSession(dir);
  await app.listen({ port: 0, host: '127.0.0.1' });
  const address = app.server.address();
  const base = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`;
  try {
    await fn({ app, base, dir });
  } finally {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Rejects if the event takes longer than `ms`. */
function within<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`no event within ${ms} ms`)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

/** Reads SSE blocks from a fetch body, skipping comments and retry hints. */
function sseReader(body: ReadableStream<Uint8Array>): {
  next(): Promise<{ event: string; data: string }>;
} {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  return {
    async next(): Promise<{ event: string; data: string }> {
      for (;;) {
        const boundary = buffer.indexOf('\n\n');
        if (boundary !== -1) {
          const block = buffer.slice(0, boundary);
          buffer = buffer.slice(boundary + 2);
          const event = /^event: (.*)$/m.exec(block)?.[1];
          if (event === undefined) continue; // comment or retry hint
          return { event, data: /^data: (.*)$/m.exec(block)?.[1] ?? '' };
        }
        const { value, done } = await reader.read();
        if (done) throw new Error('stream ended');
        buffer += decoder.decode(value, { stream: true });
      }
    },
  };
}

/** The next event with the given name, skipping any others. */
async function nextEvent(
  reader: ReturnType<typeof sseReader>,
  name: string,
): Promise<{ event: string; data: string }> {
  for (;;) {
    const event = await reader.next();
    if (event.event === name) return event;
  }
}

test('GET / redirects players straight to /play (E03 — the bare domain confused the room)', async () => {
  await withApp(async ({ app }) => {
    const res = await app.inject({ method: 'GET', url: '/', headers: { accept: 'text/html' } });
    assert.equal(res.statusCode, 302);
    assert.equal(res.headers.location, '/play');
  });
});

test('game creation opens the single game; a second is refused (E03-REQ-02, INV-4)', async () => {
  await withApp(async ({ app, dir }) => {
    const quizId = seedQuiz(dir, 2);
    // No game row yet — the host view answers 404 (matrix AD-4 error column).
    const void_ = await app.inject({ method: 'GET', url: '/api/host/game', cookies: hostCookies });
    assert.equal(void_.statusCode, 404);
    assert.equal(void_.json().error.code, 'NO_GAME');

    const res = await createGame(app, quizId);
    assert.equal(res.statusCode, 201);
    assert.ok((res.json() as { game_id: number }).game_id > 0);

    const row = gameRow(dir);
    assert.equal(row.status, 'lobby');
    assert.equal(row.phase, 'lobby');
    assert.equal(row.current_question_id, null);

    const refused = await createGame(app, quizId);
    assert.equal(refused.statusCode, 409, 'INV-4 — one game at a time');
    assert.equal(refused.json().error.code, 'GAME_ALREADY_OPEN');
    assert.match(refused.json().error.message, /déjà en cours/);
  });
});

test('an empty quiz is refused in French; an unknown quiz too (E03-REQ-22)', async () => {
  await withApp(async ({ app, dir }) => {
    const emptyId = seedQuiz(dir, 0, 'Quiz vide');
    const empty = await createGame(app, emptyId);
    assert.equal(empty.statusCode, 400);
    assert.equal(empty.json().error.code, 'EMPTY_QUIZ');
    assert.match(empty.json().error.message, /aucune question/);

    const unknown = await createGame(app, 9999);
    assert.equal(unknown.statusCode, 404);
    assert.equal(unknown.json().error.code, 'QUIZ_NOT_FOUND');

    const invalid = await app.inject({
      method: 'POST',
      url: '/api/host/game',
      payload: {},
      cookies: hostCookies,
    });
    assert.equal(invalid.statusCode, 400);
    assert.equal(invalid.json().error.code, 'INVALID_QUIZ');
  });
});

test('the host surfaces are admin-only: every /api/host call refuses without a session (Hugo, 2026-12-08)', async () => {
  await withApp(async ({ app, dir }) => {
    seedQuiz(dir, 2);
    for (const call of [
      { method: 'GET', url: '/api/host/quizzes' },
      { method: 'GET', url: '/api/host/game' },
      { method: 'GET', url: '/api/host/game/status' },
      { method: 'POST', url: '/api/host/game', payload: { quiz_id: 1 } },
      { method: 'POST', url: '/api/host/game/start' },
      { method: 'POST', url: '/api/host/game/advance' },
      { method: 'POST', url: '/api/host/game/stop' },
    ] as const) {
      const res = await app.inject(call);
      assert.equal(res.statusCode, 401, call.url);
      assert.equal(res.json().error.code, 'UNAUTHORIZED');
      assert.match(res.json().error.message, /Connecte-toi/);
    }
  });
});

test('the host stream is admin-only too; players keep their own channel (Hugo, 2026-12-08)', async () => {
  await withServer(async ({ app, base, dir }) => {
    const quizId = seedQuiz(dir, 1);
    await createGame(app, quizId);
    const refused = await fetch(`${base}/api/stream?role=host`, {
      headers: { accept: 'text/event-stream' },
    });
    assert.equal(refused.status, 401);
    await refused.body?.cancel();

    const controller = new AbortController();
    try {
      const host = await fetch(`${base}/api/stream?role=host`, {
        signal: controller.signal,
        headers: hostHeaders,
      });
      assert.equal(host.status, 200);
      await within(nextEvent(sseReader(host.body!), 'game'), 1000);

      // The player channel stays open without any session (INV-5).
      const player = await fetch(`${base}/api/stream?player=${UUID_A}`, {
        signal: controller.signal,
        headers: { accept: 'text/event-stream' },
      });
      assert.equal(player.status, 200);
    } finally {
      controller.abort();
    }
  });
});

test('the admin stops a running game: phones get their podium, a new game may open (E03-REQ-24)', async () => {
  await withServer(async ({ app, base, dir }) => {
    const quizId = seedQuiz(dir, 2);
    await createGame(app, quizId);
    await join(app, UUID_A, 'Léa');

    const controller = new AbortController();
    try {
      const stream = await fetch(`${base}/api/stream?player=${UUID_A}`, {
        signal: controller.signal,
        headers: { accept: 'text/event-stream' },
      });
      const events = sseReader(stream.body!);
      await within(nextEvent(events, 'game'), 1000);
      await startGame(app);
      await within(nextEvent(events, 'question_open'), 1000);

      const stopped = await stopGame(app);
      assert.equal(stopped.statusCode, 200);

      const podium = JSON.parse((await within(nextEvent(events, 'podium'), 1000)).data) as PodiumEvent;
      assert.deepEqual(podium.you, { rank: 1 }, 'Léa keeps a rank — her recap CTA works');

      const row = gameRow(dir);
      assert.equal(row.status, 'ended');
      assert.equal(row.phase, 'podium');
      assert.equal(row.current_question_id, null);

      // The host view is already the podium — and INV-4 reopens creation.
      const view = (
        await app.inject({ method: 'GET', url: '/api/host/game', cookies: hostCookies })
      ).json() as GameSnapshot;
      assert.equal(view.status, 'ended');
      assert.equal(view.phase, 'podium');
      const fresh = await createGame(app, quizId);
      assert.equal(fresh.statusCode, 201, 'a stopped game frees the single slot at once');
    } finally {
      controller.abort();
    }
  });
});

test('stop refuses when no game waits or runs (E03-REQ-24)', async () => {
  await withApp(async ({ app }) => {
    const res = await stopGame(app);
    assert.equal(res.statusCode, 409);
    assert.equal(res.json().error.code, 'INVALID_STATE');
  });
});

test('the status probe follows the game for the admin pages\u2019 banner (2026-12-08)', async () => {
  await withApp(async ({ app, dir }) => {
    const quizId = seedQuiz(dir, 1);
    const status = async () =>
      (await app.inject({ method: 'GET', url: '/api/host/game/status', cookies: hostCookies })).json() as {
        status: string | null;
      };
    assert.equal((await status()).status, null, 'no game — no banner');

    await createGame(app, quizId);
    assert.equal((await status()).status, 'lobby');
    await startGame(app);
    assert.equal((await status()).status, 'running');

    await stopGame(app);
    assert.equal((await status()).status, null, 'the ended game frees the banner');
  });
});

test('start opens question 1 with the 15 000 ms window, on the stream and in SQLite (E03-REQ-05)', async () => {
  await withServer(async ({ app, base, dir }) => {
    const quizId = seedQuiz(dir, 2);
    await createGame(app, quizId);

    const controller = new AbortController();
    try {
      const stream = await fetch(`${base}/api/stream?role=host`, {
        signal: controller.signal,
        headers: hostHeaders,
      });
      assert.equal(stream.status, 200);
      const events = sseReader(stream.body!);

      // E03 contract — a `game` snapshot is always sent first on (re)connect.
      const snapshot = await within(events.next(), 1000);
      assert.equal(snapshot.event, 'game');
      assert.equal((JSON.parse(snapshot.data) as GameSnapshot).phase, 'lobby');

      const startedAt = Date.now();
      const start = await startGame(app);
      assert.equal(start.statusCode, 200);

      const open = await within(nextEvent(events, 'question_open'), 1000);
      const payload = JSON.parse(open.data) as QuestionOpenEvent;
      assert.equal(payload.index, 1);
      assert.equal(Date.parse(payload.reveal_at) - Date.parse(payload.opened_at), QUESTION_DURATION_MS);
      assert.ok(Date.now() - startedAt < 1000, 'the push must follow the start at once');

      const row = gameRow(dir);
      assert.equal(row.status, 'running');
      assert.equal(row.phase, 'question');
      assert.equal(row.question_opened_at, payload.opened_at);
      assert.equal(row.question_reveal_at, payload.reveal_at);

      // A second start is refused — the machine only moves forward.
      const again = await startGame(app);
      assert.equal(again.statusCode, 409);
      assert.equal(again.json().error.code, 'INVALID_STATE');
    } finally {
      // The hijacked request would deadlock app.close() — drop the stream first.
      controller.abort();
    }
  });
});

test('advance chains reveal → standings → next question → podium, one step per call (E03-REQ-11/14/15/20)', async () => {
  await withServer(async ({ app, base, dir }) => {
    const quizId = seedQuiz(dir, 2);
    await createGame(app, quizId);
    // Two joined players — the interim standings rank everyone at 0 (3.2 seam).
    await join(app, UUID_A, 'Léa');
    await join(app, UUID_B, 'Karim');

    // The stream opens BEFORE the start so it catches the question_open push.
    const controller = new AbortController();
    try {
      const stream = await fetch(`${base}/api/stream?role=host`, {
        signal: controller.signal,
        headers: hostHeaders,
      });
      const events = sseReader(stream.body!);
      await within(nextEvent(events, 'game'), 1000); // connect snapshot (lobby)
      await startGame(app);
      const first = await within(nextEvent(events, 'question_open'), 1000);
      assert.equal((JSON.parse(first.data) as QuestionOpenEvent).index, 1);

      await advance(app);
      const reveal = await within(nextEvent(events, 'reveal'), 1000);
      assert.deepEqual(JSON.parse(reveal.data) as RevealEvent, {
        index: 1,
        correct_choice_id: correctChoiceAt(dir, 1),
      });
      assert.equal(gameRow(dir).phase, 'reveal');

      await advance(app);
      const standings = await within(nextEvent(events, 'standings'), 1000);
      const ranking = (JSON.parse(standings.data) as StandingsEvent).ranking;
      assert.deepEqual(
        ranking.map((p) => ({ name: p.name, score: p.score })),
        [
          { name: 'Léa', score: 0 },
          { name: 'Karim', score: 0 },
        ],
        'no answers exist yet — the recorded-so-far ranking at 0 points (3.2 adds speed scoring)',
      );

      await advance(app);
      const second = await within(nextEvent(events, 'question_open'), 1000);
      assert.equal((JSON.parse(second.data) as QuestionOpenEvent).index, 2);

      await advance(app);
      await within(nextEvent(events, 'reveal'), 1000);
      await advance(app);
      await within(nextEvent(events, 'standings'), 1000);
      await advance(app);
      const podium = await within(nextEvent(events, 'podium'), 1000);
      const top3 = (JSON.parse(podium.data) as PodiumEvent).top3;
      assert.equal(top3.length, 2, 'top 3 = the whole room here');
      assert.deepEqual(
        top3.map((p) => p.name),
        ['Léa', 'Karim'],
      );
    } finally {
      // The hijacked request would deadlock app.close() — drop the stream first.
      controller.abort();
    }

    const row = gameRow(dir);
    assert.equal(row.status, 'ended', 'the game ended — a new one may now be created (INV-4)');
    assert.equal(row.phase, 'podium');
    assert.equal(row.current_question_id, null);

    // The machine is closed: advance past the podium is refused, and INV-4 reopens.
    const after = await advance(app);
    assert.equal(after.statusCode, 409);
    assert.equal(after.json().error.code, 'INVALID_STATE');
    const fresh = await createGame(app, quizId);
    assert.equal(fresh.statusCode, 201, 'a new game may be created once the previous ended');
  });
});

test('the live game survives a restart — a second app instance on the same SQLite (AD-4)', async () => {
  const dir = tempDir('quizz-livit-live-restart-');
  const appA = await buildApp({ dataDir: dir, adminPassword: PASSWORD, webDist: null });
  seedSession(dir);
  const quizId = seedQuiz(dir, 2);
  await createGame(appA, quizId);
  await startGame(appA);
  await appA.close();

  // — the app process restarts on the same data dir —
  const appB = await buildApp({ dataDir: dir, adminPassword: PASSWORD, webDist: null });
  await appB.listen({ port: 0, host: '127.0.0.1' });
  const addressB = appB.server.address();
  const baseB = `http://127.0.0.1:${typeof addressB === 'object' && addressB ? addressB.port : 0}`;
  const controller = new AbortController();
  try {
    const view = await appB.inject({ method: 'GET', url: '/api/host/game', cookies: hostCookies });
    assert.equal(view.statusCode, 200);
    const state = view.json() as GameSnapshot & { reveal_at: string | null };
    assert.equal(state.status, 'running');
    assert.equal(state.phase, 'question');
    assert.equal(state.question_index, 1);

    // E03-REQ-24 — a phone reconnecting mid-question gets the snapshot, then
    // the window replay (2026-12-08) that re-arms its countdown. No reveal
    // replay exists to fake a state the machine never reached.
    const stream = await fetch(`${baseB}/api/stream?player=${UUID_A}`, {
      signal: controller.signal,
      headers: { accept: 'text/event-stream' },
    });
    const events = sseReader(stream.body!);
    const snapshot = await within(nextEvent(events, 'game'), 1000);
    assert.equal((JSON.parse(snapshot.data) as GameSnapshot).phase, 'question');
    const replayed = JSON.parse(
      (await within(nextEvent(events, 'question_open'), 1000)).data,
    ) as QuestionOpenEvent;
    assert.equal(replayed.index, 1);
    assert.ok(Date.parse(replayed.reveal_at) > Date.now(), 'the countdown rides the replay');
    await assert.rejects(within(nextEvent(events, 'reveal'), 300));

    const refused = await createGame(appB, quizId);
    assert.equal(refused.statusCode, 409, 'INV-4 survives the restart too');

    const started = await startGame(appB);
    assert.equal(started.statusCode, 409, 'the token persisted — the machine knows it started');

    const step = await advance(appB);
    assert.equal(step.statusCode, 200, 'the evening continues where it stopped');
    assert.equal(gameRow(dir).phase, 'reveal');
  } finally {
    // The hijacked request would deadlock app.close() — drop the stream first.
    controller.abort();
    await appB.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the host view carries the quiz content and the correct choice only once revealed (INV-3)', async () => {
  await withApp(async ({ app, dir }) => {
    const quizId = seedQuiz(dir, 2);
    await createGame(app, quizId);

    const lobby = (await app.inject({ method: 'GET', url: '/api/host/game', cookies: hostCookies })).json() as {
      quiz: PreloadQuiz;
      players: RosterEvent['players'];
      correct_choice_id?: number;
    };
    assert.equal(lobby.quiz.questions.length, 2);
    assert.equal(lobby.quiz.questions[0].photo_url, null, 'photo-less questions fall back to the LIVIT logo');
    assert.equal(
      JSON.stringify(lobby).includes('is_correct'),
      false,
      'the correct answer reaches clients only in the reveal event',
    );
    assert.equal(lobby.correct_choice_id, undefined);
    assert.deepEqual(lobby.players, []);

    await startGame(app);
    await advance(app);
    const revealed = (await app.inject({ method: 'GET', url: '/api/host/game', cookies: hostCookies })).json() as {
      phase: string;
      correct_choice_id?: number;
      reveal_at: string | null;
    };
    assert.equal(revealed.phase, 'reveal');
    assert.equal(revealed.correct_choice_id, correctChoiceAt(dir, 1));
    assert.ok(revealed.reveal_at, 'the timer source of truth rides the view');
  });
});

// ── Story 3.2 — the answer path (POST /api/answers, scoring, personal reveal) ──

test('scoring follows the exact speed formula on the frozen server clock (E03-REQ-10, E03-REQ-13)', async (t) => {
  // Only Date is mocked: the SSE reads and the `within` guard keep their real timers.
  t.mock.timers.enable({ apis: ['Date'] });
  const t0 = Date.now();
  await withServer(async ({ app, base, dir }) => {
    const quizId = seedQuiz(dir, 2);
    await createGame(app, quizId);
    await join(app, UUID_A, 'Léa');
    await join(app, UUID_B, 'Karim');
    // Anaïs never answers: with two of three seats filled the reveal must NOT
    // fire, so the rows can be inspected while the phase is still `question`.
    await join(app, UUID_C, 'Anaïs');

    const controller = new AbortController();
    try {
      const stream = await fetch(`${base}/api/stream?player=${UUID_B}`, {
        signal: controller.signal,
        headers: { accept: 'text/event-stream' },
      });
      const events = sseReader(stream.body!);
      await within(nextEvent(events, 'game'), 1000); // connect snapshot (lobby)
      await startGame(app);
      await within(nextEvent(events, 'question_open'), 1000);

      // Léa taps the correct tile 1 s in: 500 + round(500 × 14 000 / 15 000) = 967.
      t.mock.timers.tick(1_000);
      const fast = await answer(app, {
        player_uuid: UUID_A,
        question_id: quizFirstQuestionId(dir),
        choice_id: correctChoiceAt(dir, 1),
      });
      assert.equal(fast.statusCode, 200);
      const firstTick = await within(nextEvent(events, 'answer_count'), 1000);
      assert.deepEqual(JSON.parse(firstTick.data) as AnswerCountEvent, { answered: 1 });

      // Karim taps correct too, 14 s in: remaining 1 000 ms → 533. Arrival order = position.
      t.mock.timers.tick(13_000);
      const slow = await answer(app, {
        player_uuid: UUID_B,
        question_id: quizFirstQuestionId(dir),
        choice_id: correctChoiceAt(dir, 1),
      });
      assert.equal(slow.statusCode, 200);
      const secondTick = await within(nextEvent(events, 'answer_count'), 1000);
      assert.deepEqual(JSON.parse(secondTick.data) as AnswerCountEvent, { answered: 2 });

      // Every answer persisted with the server timestamp and remaining time,
      // BEFORE any reveal — the phase is still `question` here (E03-REQ-17, AD-4).
      const rows = answerRows(dir);
      assert.equal(rows.length, 2);
      assert.deepEqual(
        rows.map((row) => ({ points: row.points, position: row.position, remaining_ms: row.remaining_ms })),
        [
          { points: 967, position: 1, remaining_ms: 14_000 },
          { points: 533, position: 2, remaining_ms: 1_000 },
        ],
      );
      assert.equal(rows[0].answered_at, new Date(t0 + 1_000).toISOString(), 'the server clock signed the answer');
      assert.equal(rows[1].answered_at, new Date(t0 + 14_000).toISOString());
      assert.equal(gameRow(dir).phase, 'question');
    } finally {
      // The hijacked request would deadlock app.close() — drop the stream first.
      controller.abort();
    }
  });
});

/** The id of the first question (position 1) — the one start opens. */
function quizFirstQuestionId(dir: string): number {
  const db = new Database(joinPath(dir, 'quizz.db'));
  try {
    const row = db.prepare('SELECT id FROM question WHERE position = 1').get() as { id: number };
    return row.id;
  } finally {
    db.close();
  }
}

test('a duplicate answer is refused and the first stands (E03-REQ-08)', async () => {
  await withApp(async ({ app, dir }) => {
    const quizId = seedQuiz(dir, 1);
    await createGame(app, quizId);
    // Two seats: one answered seat must not close the question (all-answered reveal).
    await join(app, UUID_A, 'Léa');
    await join(app, UUID_B, 'Karim');
    await startGame(app);

    const first = await answer(app, {
      player_uuid: UUID_A,
      question_id: quizFirstQuestionId(dir),
      choice_id: correctChoiceAt(dir, 1),
    });
    assert.equal(first.statusCode, 200);

    const second = await answer(app, {
      player_uuid: UUID_A,
      question_id: quizFirstQuestionId(dir),
      choice_id: choiceAt(dir, 1, 2),
    });
    assert.equal(second.statusCode, 409);
    assert.equal(second.json().error.code, 'ALREADY_ANSWERED');
    assert.match(second.json().error.message, /déjà répondu/);

    const rows = answerRows(dir);
    assert.equal(rows.length, 1, 'the first answer stands — no second row');
    assert.equal(rows[0].choice_id, correctChoiceAt(dir, 1));
  });
});

test('a late answer is refused with no row; the window end is the deadline (E03-REQ-09)', async (t) => {
  t.mock.timers.enable({ apis: ['Date'] });
  await withApp(async ({ app, dir }) => {
    const quizId = seedQuiz(dir, 1);
    await createGame(app, quizId);
    await join(app, UUID_A, 'Léa');
    await startGame(app);

    t.mock.timers.tick(QUESTION_DURATION_MS + 1);
    const late = await answer(app, {
      player_uuid: UUID_A,
      question_id: quizFirstQuestionId(dir),
      choice_id: correctChoiceAt(dir, 1),
    });
    assert.equal(late.statusCode, 409);
    assert.equal(late.json().error.code, 'QUESTION_CLOSED');
    assert.match(late.json().error.message, /Trop tard/);
    assert.equal(answerRows(dir).length, 0, 'a miss writes no answer row');

    // Once the machine moved on, the question is simply no longer open.
    await advance(app);
    const closed = await answer(app, {
      player_uuid: UUID_A,
      question_id: quizFirstQuestionId(dir),
      choice_id: correctChoiceAt(dir, 1),
    });
    assert.equal(closed.statusCode, 409);
    assert.equal(closed.json().error.code, 'INVALID_STATE');
    assert.equal(answerRows(dir).length, 0);
  });
});

test('the answer route is auth-free but identity-keyed and validates the choice (INV-3, INV-5)', async () => {
  await withApp(async ({ app, dir }) => {
    const quizId = seedQuiz(dir, 2);
    await createGame(app, quizId);
    await join(app, UUID_A, 'Léa');

    // Still in lobby — nothing to answer yet.
    const early = await answer(app, {
      player_uuid: UUID_A,
      question_id: quizFirstQuestionId(dir),
      choice_id: correctChoiceAt(dir, 1),
    });
    assert.equal(early.statusCode, 409);
    assert.equal(early.json().error.code, 'INVALID_STATE');

    await startGame(app);
    const questionId = quizFirstQuestionId(dir);
    const cases: { body: Record<string, unknown>; status: number; code: string }[] = [
      { body: { player_uuid: 'not-a-uuid', question_id: questionId, choice_id: 1 }, status: 400, code: 'INVALID_UUID' },
      { body: { player_uuid: UUID_A, question_id: questionId }, status: 400, code: 'INVALID_ANSWER' },
      { body: { player_uuid: UUID_A, question_id: questionId, choice_id: '1' }, status: 400, code: 'INVALID_ANSWER' },
      { body: { player_uuid: UUID_B, question_id: questionId, choice_id: correctChoiceAt(dir, 1) }, status: 404, code: 'NOT_FOUND' },
      // A choice of question 2 does not belong to the open question 1 (INV-3).
      { body: { player_uuid: UUID_A, question_id: questionId, choice_id: correctChoiceAt(dir, 2) }, status: 400, code: 'INVALID_CHOICE' },
    ];
    for (const { body, status, code } of cases) {
      const res = await answer(app, body);
      assert.equal(res.statusCode, status, JSON.stringify(body));
      assert.equal(res.json().error.code, code);
      assert.match(res.json().error.message, /\S/, 'the refusal is French and spelled out');
    }
    assert.equal(answerRows(dir).length, 0, 'no refused body wrote a row');
  });
});

test('the reveal fires by itself once every joined player has answered, with personal results (E03-REQ-11 rule, E03-REQ-12)', async () => {
  await withServer(async ({ app, base, dir }) => {
    const quizId = seedQuiz(dir, 2);
    await createGame(app, quizId);
    await join(app, UUID_A, 'Léa');
    await join(app, UUID_B, 'Karim');

    const controller = new AbortController();
    const controllerB = new AbortController();
    try {
      const hostStream = await fetch(`${base}/api/stream?role=host`, {
        signal: controller.signal,
        headers: hostHeaders,
      });
      const playerStream = await fetch(`${base}/api/stream?player=${UUID_B}`, {
        signal: controllerB.signal,
        headers: { accept: 'text/event-stream' },
      });
      const hostEvents = sseReader(hostStream.body!);
      const playerEvents = sseReader(playerStream.body!);
      await within(nextEvent(hostEvents, 'game'), 1000);
      await within(nextEvent(playerEvents, 'game'), 1000);
      await startGame(app);
      await within(nextEvent(hostEvents, 'question_open'), 1000);
      await within(nextEvent(playerEvents, 'question_open'), 1000);

      // Léa answers first — one of two joined players, so no reveal yet.
      await answer(app, {
        player_uuid: UUID_A,
        question_id: quizFirstQuestionId(dir),
        choice_id: correctChoiceAt(dir, 1),
      });
      const firstTick = await within(nextEvent(playerEvents, 'answer_count'), 1000);
      assert.deepEqual(JSON.parse(firstTick.data) as AnswerCountEvent, { answered: 1 });

      // Karim's wrong answer completes the room: the server reveals at once,
      // with no host advance (E03-REQ-11's all-answered rule).
      await answer(app, {
        player_uuid: UUID_B,
        question_id: quizFirstQuestionId(dir),
        choice_id: choiceAt(dir, 1, 2),
      });
      const secondTick = await within(nextEvent(playerEvents, 'answer_count'), 1000);
      assert.deepEqual(JSON.parse(secondTick.data) as AnswerCountEvent, { answered: 2 });

      const personal = await within(nextEvent(playerEvents, 'reveal'), 1000);
      const personalData = JSON.parse(personal.data) as RevealEvent;
      // A wrong answer keeps no rank (Hugo, 2026-12-07: « Raté — 0 pt »).
      assert.deepEqual(personalData.result, {
        choice_id: choiceAt(dir, 1, 2),
        correct: false,
        points: 0,
        position: null,
      });

      const aggregate = await within(nextEvent(hostEvents, 'reveal'), 1000);
      const aggregateData = JSON.parse(aggregate.data) as RevealEvent;
      assert.equal('result' in aggregateData, false, 'the host connection gets the aggregate only');
      assert.deepEqual(
        { index: aggregateData.index, correct_choice_id: aggregateData.correct_choice_id },
        { index: 1, correct_choice_id: correctChoiceAt(dir, 1) },
      );
      assert.equal(gameRow(dir).phase, 'reveal', 'the machine moved without any host advance');
    } finally {
      // The hijacked requests would deadlock app.close() — drop the streams first.
      controller.abort();
      controllerB.abort();
    }
  });
});

test('the displayed rank counts correct answers only — « 1er = premier à avoir trouvé » (Hugo, 2026-12-07)', async () => {
  await withServer(async ({ app, base, dir }) => {
    const quizId = seedQuiz(dir, 1);
    await createGame(app, quizId);
    await join(app, UUID_A, 'Léa');
    await join(app, UUID_B, 'Karim');

    const controller = new AbortController();
    try {
      const stream = await fetch(`${base}/api/stream?player=${UUID_B}`, {
        signal: controller.signal,
        headers: { accept: 'text/event-stream' },
      });
      const events = sseReader(stream.body!);
      await within(nextEvent(events, 'game'), 1000);
      await startGame(app);
      await within(nextEvent(events, 'question_open'), 1000);

      // Léa taps a wrong choice first (arrival 1); Karim finds the answer
      // second (arrival 2): his displayed rank is still « 1er » — the count
      // is over correct answers, not all taps. Two of two joined players:
      // the reveal fires by itself.
      await answer(app, {
        player_uuid: UUID_A,
        question_id: quizFirstQuestionId(dir),
        choice_id: choiceAt(dir, 1, 2),
      });
      await answer(app, {
        player_uuid: UUID_B,
        question_id: quizFirstQuestionId(dir),
        choice_id: correctChoiceAt(dir, 1),
      });
      const reveal = await within(nextEvent(events, 'reveal'), 1000);
      const data = JSON.parse(reveal.data) as RevealEvent;
      assert.equal(data.result!.correct, true);
      assert.equal(data.result!.position, 1);
      assert.ok(data.result!.points >= 500);
    } finally {
      controller.abort();
    }
  });
});

test('a missed question leaves no result and scores 0 — the honest path (E03-REQ-09, E03-REQ-12)', async (t) => {
  t.mock.timers.enable({ apis: ['Date'] });
  await withServer(async ({ app, base, dir }) => {
    const quizId = seedQuiz(dir, 2);
    await createGame(app, quizId);
    await join(app, UUID_A, 'Léa');
    await join(app, UUID_B, 'Karim');

    const controller = new AbortController();
    try {
      // Karim's phone is on the stream but he never taps.
      const playerStream = await fetch(`${base}/api/stream?player=${UUID_B}`, {
        signal: controller.signal,
        headers: { accept: 'text/event-stream' },
      });
      const events = sseReader(playerStream.body!);
      await within(nextEvent(events, 'game'), 1000);
      await startGame(app);
      await within(nextEvent(events, 'question_open'), 1000);

      t.mock.timers.tick(1_000);
      await answer(app, {
        player_uuid: UUID_A,
        question_id: quizFirstQuestionId(dir),
        choice_id: correctChoiceAt(dir, 1),
      });

      // One of two answered — the host advance (window-end fallback) reveals.
      await advance(app);
      const reveal = await within(nextEvent(events, 'reveal'), 1000);
      const data = JSON.parse(reveal.data) as RevealEvent;
      assert.equal('result' in data, false, 'no answer row — no personal result');
      assert.deepEqual(
        { index: data.index, correct_choice_id: data.correct_choice_id },
        { index: 1, correct_choice_id: correctChoiceAt(dir, 1) },
      );

      await advance(app);
      const standings = await within(nextEvent(events, 'standings'), 1000);
      assert.deepEqual(
        (JSON.parse(standings.data) as StandingsEvent).ranking.map((p) => ({ name: p.name, score: p.score })),
        [
          { name: 'Léa', score: 967 },
          { name: 'Karim', score: 0 },
        ],
        'the missed question scores 0, the answered one its speed points',
      );
    } finally {
      controller.abort();
    }
  });
});

test('answers recorded before the reveal survive a restart and score right (E03-REQ-17, AD-4)', async (t) => {
  t.mock.timers.enable({ apis: ['Date'] });
  const dir = tempDir('quizz-livit-answers-restart-');
  const appA = await buildApp({ dataDir: dir, adminPassword: PASSWORD, webDist: null });
  seedSession(dir);
  try {
    const quizId = seedQuiz(dir, 2);
    await createGame(appA, quizId);
    await join(appA, UUID_A, 'Léa');
    await join(appA, UUID_B, 'Karim');
    // Anaïs stays silent: two of three answered must not trigger the reveal,
    // so the kill lands while the question is still open.
    await join(appA, UUID_C, 'Anaïs');
    await startGame(appA);

    t.mock.timers.tick(1_000);
    await answer(appA, { player_uuid: UUID_A, question_id: quizFirstQuestionId(dir), choice_id: correctChoiceAt(dir, 1) });
    await answer(appA, { player_uuid: UUID_B, question_id: quizFirstQuestionId(dir), choice_id: choiceAt(dir, 1, 2) });

    // The kill happens BEFORE the reveal — the rows must already be in SQLite.
    const rows = answerRows(dir);
    assert.equal(rows.length, 2);
    assert.deepEqual(
      rows.map((row) => ({ points: row.points, position: row.position })),
      [
        { points: 967, position: 1 },
        { points: 0, position: 2 },
      ],
    );
    assert.equal(gameRow(dir).phase, 'question');
  } finally {
    await appA.close();
  }

  // — the app process restarts on the same SQLite dir —
  const appB = await buildApp({ dataDir: dir, adminPassword: PASSWORD, webDist: null });
  try {
    // The session persisted with the database — the machine still takes its host.
    const step = await advance(appB);
    assert.equal(step.statusCode, 200, 'the evening continues where it stopped');
    assert.equal(gameRow(dir).phase, 'reveal');

    const view = (await appB.inject({ method: 'GET', url: '/api/host/game', cookies: hostCookies })).json() as GameSnapshot;
    assert.deepEqual(
      view.scores.map((row) => ({ name: row.name, score: row.score })),
      [
        { name: 'Léa', score: 967 },
        { name: 'Karim', score: 0 },
        { name: 'Anaïs', score: 0 },
      ],
      'the reveal computed the persisted answers',
    );
  } finally {
    await appB.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

// ── Story 3.3 — the rehearsal: restart restore, reconnect resync, 40 clients ──

test('a restart mid-lobby keeps the roster and ready states (E03-REQ-18)', async () => {
  const dir = tempDir('quizz-livit-s3-lobby-');
  const appA = await buildApp({ dataDir: dir, adminPassword: PASSWORD, webDist: null });
  seedSession(dir);
  const quizId = seedQuiz(dir, 2);
  await createGame(appA, quizId);
  await join(appA, UUID_A, 'Léa');
  await join(appA, UUID_B, 'Karim');
  await appA.inject({ method: 'POST', url: '/api/players/me/ready', payload: { player_uuid: UUID_A } });
  await appA.close();

  // — the app process restarts on the same data dir —
  const appB = await buildApp({ dataDir: dir, adminPassword: PASSWORD, webDist: null });
  try {
    const view = (await appB.inject({ method: 'GET', url: '/api/host/game', cookies: hostCookies })).json() as {
      status: string;
      players: { name: string; ready: boolean }[];
    };
    assert.equal(view.status, 'lobby');
    assert.deepEqual(
      view.players.map((p) => ({ name: p.name, ready: p.ready })),
      [
        { name: 'Léa', ready: true },
        { name: 'Karim', ready: false },
      ],
      'the roster and its ready states survived the restart (INV-5 restore path)',
    );
    // The lobby still works exactly like before the outage.
    const late = await join(appB, UUID_C, 'Anaïs');
    assert.equal(late.statusCode, 201);
    const ready = await appB.inject({
      method: 'POST',
      url: '/api/players/me/ready',
      payload: { player_uuid: UUID_B },
    });
    assert.equal(ready.statusCode, 200);
  } finally {
    await appB.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

/** Question ids (position order) and each one's correct choice id, read once. */
function quizAnswerKeys(dir: string): { questionIds: number[]; correctIds: number[] } {
  const db = new Database(joinPath(dir, 'quizz.db'));
  try {
    const questionIds = (db.prepare('SELECT id FROM question ORDER BY position').all() as { id: number }[]).map(
      (row) => row.id,
    );
    const correctIds = questionIds.map(
      (id) => (db.prepare('SELECT id FROM choice WHERE question_id = ? AND is_correct = 1').get(id) as { id: number }).id,
    );
    return { questionIds, correctIds };
  } finally {
    db.close();
  }
}

test('a restart mid-question re-arms a full window — the question resumes from 0 (2026-12-08)', async () => {
  const dir = tempDir('quizz-livit-s3-restore-');
  const appA = await buildApp({ dataDir: dir, adminPassword: PASSWORD, webDist: null });
  seedSession(dir);
  const quizId = seedQuiz(dir, 2);
  await createGame(appA, quizId);
  await join(appA, UUID_A, 'Léa');
  await join(appA, UUID_B, 'Karim');
  // Anaïs never answers: her seat keeps the question open across the outage.
  await join(appA, UUID_C, 'Anaïs');
  await startGame(appA);
  await answer(appA, {
    player_uuid: UUID_A,
    question_id: quizFirstQuestionId(dir),
    choice_id: correctChoiceAt(dir, 1),
  });
  await appA.close();

  // — the process restarts on the same data dir: the window resumes from 0 —
  const appB = await buildApp({ dataDir: dir, adminPassword: PASSWORD, webDist: null });
  await appB.listen({ port: 0, host: '127.0.0.1' });
  const addressB = appB.server.address();
  const baseB = `http://127.0.0.1:${typeof addressB === 'object' && addressB ? addressB.port : 0}`;
  const controllers: AbortController[] = [];
  try {
    const row = gameRow(dir);
    assert.equal(row.phase, 'question', 'the question survives — nothing is stuck');
    assert.equal(row.status, 'running');
    const reArmedAt = Date.parse(row.question_reveal_at ?? '');
    assert.ok(
      Math.abs(reArmedAt - Date.now() - QUESTION_DURATION_MS) < 2_000,
      'a full fresh window — everyone still answers on equal footing',
    );
    assert.deepEqual(
      answerRows(dir).map((r) => ({ points: r.points, position: r.position })),
      [{ points: 1_000, position: 1 }],
      'the answer recorded before the kill is intact (full-window speed points)',
    );

    // Léa's tap stands (one answer per seat); Karim answers inside the fresh
    // window — the exact resume the evening needs after an outage.
    const duplicate = await answer(appB, {
      player_uuid: UUID_A,
      question_id: quizFirstQuestionId(dir),
      choice_id: correctChoiceAt(dir, 1),
    });
    assert.equal(duplicate.statusCode, 409);
    assert.equal(duplicate.json().error.code, 'ALREADY_ANSWERED');
    const karim = await answer(appB, {
      player_uuid: UUID_B,
      question_id: quizFirstQuestionId(dir),
      choice_id: correctChoiceAt(dir, 1),
    });
    assert.equal(karim.statusCode, 200, 'the re-armed window accepts answers again');

    // Reconnects resync: snapshot first, then the window replay that puts the
    // phone's countdown back (2026-12-08).
    const controller = new AbortController();
    controllers.push(controller);
    const stream = await fetch(`${baseB}/api/stream?player=${UUID_B}`, {
      signal: controller.signal,
      headers: { accept: 'text/event-stream' },
    });
    const events = sseReader(stream.body!);
    const snapshot = await within(nextEvent(events, 'game'), 1000);
    assert.equal((JSON.parse(snapshot.data) as GameSnapshot).phase, 'question');
    const replayed = JSON.parse(
      (await within(nextEvent(events, 'question_open'), 1000)).data,
    ) as QuestionOpenEvent;
    assert.deepEqual(
      { index: replayed.index, reveal_at: replayed.reveal_at },
      { index: 1, reveal_at: row.question_reveal_at },
    );

    // The evening continues: the host reveals — and the reveal replay still
    // lands latecomers on the truth (E03-REQ-18/24).
    const step = await advance(appB);
    assert.equal(step.statusCode, 200);
    const reveal = await within(nextEvent(events, 'reveal'), 1000);
    assert.equal((JSON.parse(reveal.data) as RevealEvent).correct_choice_id, correctChoiceAt(dir, 1));

    const anaisController = new AbortController();
    controllers.push(anaisController);
    const anaisStream = await fetch(`${baseB}/api/stream?player=${UUID_C}`, {
      signal: anaisController.signal,
      headers: { accept: 'text/event-stream' },
    });
    const anais = sseReader(anaisStream.body!);
    await within(nextEvent(anais, 'game'), 1000);
    const late = await within(nextEvent(anais, 'reveal'), 1000);
    assert.equal('result' in (JSON.parse(late.data) as RevealEvent), false, 'Pas de réponse — 0 pt');
  } finally {
    for (const controller of controllers) controller.abort();
    await appB.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a restart with every seat answered reveals at once — no dead window re-projected (2026-12-08)', async () => {
  const dir = tempDir('quizz-livit-s3-all-answered-');
  const appA = await buildApp({ dataDir: dir, adminPassword: PASSWORD, webDist: null });
  seedSession(dir);
  const quizId = seedQuiz(dir, 1);
  await createGame(appA, quizId);
  await join(appA, UUID_A, 'Léa');
  await join(appA, UUID_B, 'Karim');
  await startGame(appA);
  await appA.close();

  // Every seat answered, written directly: the route would have revealed by
  // itself (all-answered rule) — the kill lands before any client reacts.
  const db = new Database(joinPath(dir, 'quizz.db'));
  try {
    const gameId = (db.prepare('SELECT id FROM game ORDER BY id DESC LIMIT 1').get() as { id: number }).id;
    const questionId = quizFirstQuestionId(dir);
    const correct = correctChoiceAt(dir, 1);
    const now = new Date().toISOString();
    const seats = db
      .prepare('SELECT id FROM participant WHERE game_id = ? ORDER BY id')
      .all(gameId) as { id: number }[];
    for (const [i, seat] of seats.entries()) {
      db.prepare(
        `INSERT INTO answer (game_id, question_id, participant_id, choice_id, answered_at, remaining_ms, points, position)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(gameId, questionId, seat.id, correct, now, 10_000, 833, i + 1);
    }
  } finally {
    db.close();
  }

  const appB = await buildApp({ dataDir: dir, adminPassword: PASSWORD, webDist: null });
  try {
    assert.equal(gameRow(dir).phase, 'reveal', 'the boot revealed the dead question at once');
    const view = (await appB.inject({ method: 'GET', url: '/api/host/game', cookies: hostCookies })).json() as {
      phase: string;
      correct_choice_id?: number;
      scores: { name: string; score: number }[];
    };
    assert.equal(view.phase, 'reveal');
    assert.equal(view.correct_choice_id, correctChoiceAt(dir, 1), 'INV-3 — revealed to the host view');
    assert.deepEqual(
      view.scores.map((s) => ({ name: s.name, score: s.score })),
      [
        { name: 'Léa', score: 833 },
        { name: 'Karim', score: 833 },
      ],
      'the persisted answers scored',
    );
  } finally {
    await appB.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a latecomer joins the running game — the live question is theirs, past ones score 0 (2026-12-08)', async () => {
  await withApp(async ({ app, dir }) => {
    const quizId = seedQuiz(dir, 2);
    await createGame(app, quizId);
    await join(app, UUID_A, 'Léa');
    await startGame(app); // question 1 opens
    await advance(app); // reveal 1 — nobody answered
    await advance(app); // standings
    await advance(app); // question 2 opens

    const late = await join(app, UUID_B, 'Zed');
    assert.equal(late.statusCode, 201, 'the running game takes the latecomer');

    // Question 1 is already past: no row, the honest miss — « Pas de réponse ».
    const { questionIds, correctIds } = quizAnswerKeys(dir);
    const past = await answer(app, {
      player_uuid: UUID_B,
      question_id: questionIds[0],
      choice_id: correctIds[0],
    });
    assert.equal(past.statusCode, 409);
    assert.equal(past.json().error.code, 'INVALID_STATE');

    // The live question is theirs to answer, with the same speed scoring.
    const live = await answer(app, {
      player_uuid: UUID_B,
      question_id: questionIds[1],
      choice_id: correctIds[1],
    });
    assert.equal(live.statusCode, 200);

    // Léa slept through both: the standings rank the latecomer's 1 000 above
    // her two misses at 0.
    const view = (await app.inject({ method: 'GET', url: '/api/host/game', cookies: hostCookies })).json() as {
      scores: { name: string; score: number }[];
    };
    assert.deepEqual(
      view.scores.map((s) => ({ name: s.name, score: s.score })),
      [
        { name: 'Zed', score: 1_000 },
        { name: 'Léa', score: 0 },
      ],
    );
  });
});

test('40 concurrent clients play a full quiz with only answer and advance traffic (E03-REQ-21, INV-2)', async () => {
  const PLAYERS = 40;
  const QUESTIONS = 40;
  const dir = tempDir('quizz-livit-s3-rehearsal-');
  const app = await buildApp({ dataDir: dir, adminPassword: PASSWORD, webDist: null });
  seedSession(dir);
  await app.listen({ port: 0, host: '127.0.0.1' });
  const address = app.server.address();
  const base = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`;
  // The INV-2 audit: every client-initiated request on the real wire. app.inject
  // never reaches this server, so the setup calls (create/join/start) stay out
  // of the log by construction — everything logged happened over real sockets.
  const requests: { m: string; u: string }[] = [];
  app.server.on('request', (req) => {
    requests.push({ m: req.method ?? '', u: (req.url ?? '').split('?')[0] });
  });
  const controllers: AbortController[] = [];
  try {
    const quizId = seedQuiz(dir, QUESTIONS);
    await createGame(app, quizId);
    const uuids = Array.from({ length: PLAYERS }, () => randomUUID());
    for (const [i, uuid] of uuids.entries()) await join(app, uuid, `Joueur ${i + 1}`);
    const { questionIds, correctIds } = quizAnswerKeys(dir);
    assert.equal(questionIds.length, QUESTIONS);

    // 40 SSE connections held open for the whole quiz (the one transport).
    const streams = await Promise.all(
      uuids.map((uuid) => {
        const controller = new AbortController();
        controllers.push(controller);
        return fetch(`${base}/api/stream?player=${uuid}`, {
          signal: controller.signal,
          headers: { accept: 'text/event-stream' },
        });
      }),
    );
    for (const stream of streams) assert.equal(stream.status, 200);
    const events = sseReader(streams[0].body!);
    await within(nextEvent(events, 'game'), 1000); // connect snapshot (lobby)
    assert.equal((await startGame(app)).statusCode, 200, 'question 1 opens');

    const answerPost = (uuid: string, questionId: number, choiceId: number) =>
      fetch(`${base}/api/answers`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ player_uuid: uuid, question_id: questionId, choice_id: choiceId }),
      });
    const advancePost = () =>
      fetch(`${base}/api/host/game/advance`, {
        method: 'POST',
        headers: { cookie: `sid=${SESSION_SID}` },
      });

    const quizStart = Date.now();
    let slowestBatchMs = 0;
    for (let q = 1; q <= QUESTIONS; q += 1) {
      if (q > 1) {
        const open = await within(nextEvent(events, 'question_open'), 1000);
        assert.equal((JSON.parse(open.data) as QuestionOpenEvent).index, q);
      }
      // The full room taps at once — 40 concurrent answers on one question.
      const batchStart = Date.now();
      const responses = await Promise.all(
        uuids.map((uuid) => answerPost(uuid, questionIds[q - 1], correctIds[q - 1])),
      );
      slowestBatchMs = Math.max(slowestBatchMs, Date.now() - batchStart);
      for (const res of responses) assert.equal(res.status, 200, `question ${q} answer must register`);
      // The all-answered reveal fires on the 40th answer, with the reader's
      // own personal result — correct, speed-scored, arrival position 1..40.
      const reveal = JSON.parse((await within(nextEvent(events, 'reveal'), 1000)).data) as RevealEvent;
      assert.equal(reveal.index, q);
      assert.equal(reveal.correct_choice_id, correctIds[q - 1]);
      assert.ok(reveal.result, 'the reader answered — a personal result rides the reveal');
      assert.equal(reveal.result!.correct, true);
      assert.ok(reveal.result!.points >= 500 && reveal.result!.points <= 1000, `speed points in range, got ${reveal.result!.points}`);
      assert.ok(reveal.result!.position !== null && reveal.result!.position >= 1 && reveal.result!.position <= PLAYERS);
      // The host chains: reveal → standings → next question (or podium).
      assert.equal((await advancePost()).status, 200);
      const standings = JSON.parse((await within(nextEvent(events, 'standings'), 1000)).data) as StandingsEvent;
      assert.equal(standings.ranking.length, PLAYERS, 'the standings cover the whole room');
      for (let i = 1; i < PLAYERS; i += 1) {
        assert.ok(standings.ranking[i - 1].score >= standings.ranking[i].score, 'standings stay sorted');
      }
      assert.ok(
        standings.ranking[PLAYERS - 1].score >= 500 * q,
        'everyone answered every question correctly — even last place',
      );
      assert.equal((await advancePost()).status, 200);
    }
    const podium = JSON.parse((await within(nextEvent(events, 'podium'), 1000)).data) as PodiumEvent;
    assert.equal(podium.top3.length, 3);
    assert.ok(podium.you && podium.you.rank >= 1 && podium.you.rank <= PLAYERS, 'the reader keeps a real rank');

    const elapsedMs = Date.now() - quizStart;
    assert.ok(elapsedMs < 30_000, `the full quiz must complete in seconds, took ${elapsedMs} ms`);
    assert.ok(slowestBatchMs < 2_000, `no player-visible lag in answer registration, worst batch ${slowestBatchMs} ms`);

    // INV-2 audit — from the first answer POST onward the wire carries ONLY
    // answers and host advances; before it, only the 40 stream connections.
    const firstAnswer = requests.findIndex((r) => r.u === '/api/answers');
    assert.ok(firstAnswer > 0, 'the answers ran over real sockets');
    for (const [i, r] of requests.entries()) {
      if (i < firstAnswer) {
        assert.equal(`${r.m} ${r.u}`, 'GET /api/stream', `unexpected pre-question request: ${r.m} ${r.u}`);
      } else {
        assert.ok(
          (r.m === 'POST' && r.u === '/api/answers') || (r.m === 'POST' && r.u === '/api/host/game/advance'),
          `INV-2 violation on the wire: ${r.m} ${r.u}`,
        );
      }
    }
    const answerCount = requests.filter((r) => r.u === '/api/answers').length;
    const advanceCount = requests.filter((r) => r.u === '/api/host/game/advance').length;
    assert.equal(answerCount, PLAYERS * QUESTIONS, 'exactly 40 answers per question');
    assert.equal(advanceCount, QUESTIONS * 2, 'exactly two advances per question');

    // The recorded truth: every question holds 40 rows, arrival positions 1..40.
    const rows = answerRows(dir);
    assert.equal(rows.length, PLAYERS * QUESTIONS);
    const firstQuestionRows = rows.filter((r) => r.question_id === questionIds[0]);
    assert.deepEqual(
      firstQuestionRows.map((r) => r.position).sort((a, b) => a - b),
      Array.from({ length: PLAYERS }, (_, i) => i + 1),
      'arrival positions are exactly 1..40',
    );
    for (const r of firstQuestionRows) {
      assert.ok(r.points >= 500 && r.points <= 1000, 'every correct answer is speed-scored');
    }
    assert.equal(gameRow(dir).status, 'ended');
    assert.equal(gameRow(dir).phase, 'podium');
  } finally {
    // The hijacked requests would deadlock app.close() — drop the streams first.
    for (const controller of controllers) controller.abort();
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
