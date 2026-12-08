import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join as joinPath } from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { buildApp } from './app.ts';
import { AVATAR_COUNT, avatarUrl, type ParticipantView, type PlayerMe, type PreloadQuiz, type RosterEvent } from '../shared/types.ts';

const PASSWORD = 'mot-de-passe-soiree';
const UUID = '3fa85f64-5717-45c2-b3fc-2c963f66afa6';

interface Ctx {
  app: Awaited<ReturnType<typeof buildApp>>;
  dir: string;
}

/** Each test gets its own temp SQLite dir — fast, no polling, no shared state. */
async function withApp(
  fn: (ctx: Ctx) => Promise<void>,
  opts: { webDist?: string } = {},
): Promise<void> {
  const dir = mkdtempSync(joinPath(tmpdir(), 'quizz-livit-join-'));
  const app = await buildApp({
    dataDir: dir,
    adminPassword: PASSWORD,
    webDist: opts.webDist ?? null,
  });
  try {
    await fn({ app, dir });
  } finally {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Seeds a quiz, `questionCount` questions (the first with a photo) and the
 * lobby `game` row — shortcut per the story note: the host flow that creates
 * it for real arrives with E03.
 */
function seedLobbyGame(dir: string, questionCount = 2): number {
  const db = new Database(joinPath(dir, 'quizz.db'));
  try {
    const now = new Date().toISOString();
    const quiz = db
      .prepare('INSERT INTO quiz (name, created_at, updated_at) VALUES (?, ?, ?)')
      .run('Quiz de la soirée', now, now);
    const quizId = Number(quiz.lastInsertRowid);
    const insertQuestion = db.prepare(
      'INSERT INTO question (quiz_id, position, text, photo, created_at) VALUES (?, ?, ?, ?, ?)',
    );
    const insertChoice = db.prepare(
      'INSERT INTO choice (question_id, position, text, is_correct) VALUES (?, ?, ?, ?)',
    );
    for (let i = 1; i <= questionCount; i += 1) {
      const photo = i === 1 ? Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) : null;
      const row = insertQuestion.run(quizId, i, `Question ${i}`, photo, now);
      const questionId = Number(row.lastInsertRowid);
      for (let j = 1; j <= 4; j += 1) insertChoice.run(questionId, j, `Réponse ${j}`, j === 1 ? 1 : 0);
    }
    const game = db
      .prepare("INSERT INTO game (quiz_id, status, created_at) VALUES (?, 'lobby', ?)")
      .run(quizId, now);
    return Number(game.lastInsertRowid);
  } finally {
    db.close();
  }
}

const join = (app: Ctx['app'], body: Record<string, unknown>) =>
  app.inject({ method: 'POST', url: '/api/join', payload: body });

test('opening /play serves the SPA directly, no room code (E02-REQ-01)', async () => {
  const web = mkdtempSync(joinPath(tmpdir(), 'quizz-livit-web-'));
  writeFileSync(joinPath(web, 'index.html'), '<!doctype html><title>LIVIT</title>spa-shell');
  await withApp(
    async ({ app }) => {
      for (const url of ['/play', '/play/lobby']) {
        const res = await app.inject({ method: 'GET', url, headers: { accept: 'text/html' } });
        assert.equal(res.statusCode, 200, `${url} must serve the SPA shell`);
        assert.ok(res.body.includes('spa-shell'), `${url} must carry the SPA, not a room code form`);
      }
    },
    { webDist: web },
  );
  rmSync(web, { recursive: true, force: true });
});

test('one POST seats the player in the lobby, waiting (E02-REQ-03, E02-REQ-06)', async () => {
  await withApp(async ({ app, dir }) => {
    seedLobbyGame(dir);
    const res = await join(app, { player_uuid: UUID, name: 'Léa', avatar_id: 3 });
    assert.equal(res.statusCode, 201);
    const participant = res.json() as ParticipantView;
    assert.equal(participant.name, 'Léa');
    assert.equal(participant.avatar_id, 3);
    assert.equal(participant.ready, false, 'a fresh join waits — preload not reported yet (INV-1)');

    const me = await app.inject({ method: 'GET', url: `/api/players/me?player_uuid=${UUID}` });
    assert.equal(me.statusCode, 200);
    assert.deepEqual(me.json(), {
      game_id: participant.game_id,
      name: 'Léa',
      avatar_id: 3,
      ready: false,
      game_status: 'lobby',
    });
  });
});

test('the preload payload carries every question but never is_correct (E02-REQ-07)', async () => {
  await withApp(async ({ app, dir }) => {
    seedLobbyGame(dir);
    const res = await app.inject({ method: 'GET', url: '/api/game/quiz' });
    assert.equal(res.statusCode, 200);
    const quiz = res.json() as PreloadQuiz;
    assert.equal(quiz.name, 'Quiz de la soirée');
    assert.equal(quiz.questions.length, 2);
    const [withPhoto, withoutPhoto] = quiz.questions;
    assert.equal(withPhoto.photo_url, `/media/photos/${withPhoto.id}`);
    assert.equal(withoutPhoto.photo_url, null, 'photo-less questions fall back to the LIVIT logo');
    for (const question of quiz.questions) {
      assert.deepEqual(Object.keys(question).sort(), ['choices', 'id', 'photo_url', 'position', 'text']);
      for (const choice of question.choices) {
        assert.deepEqual(Object.keys(choice).sort(), ['id', 'position', 'text']);
      }
    }
    assert.equal(
      JSON.stringify(quiz).includes('is_correct'),
      false,
      'the correct answer reaches clients only in E03’s reveal event',
    );
    // The photo URL the client preloads must actually resolve (INV-1).
    const photo = await app.inject({ method: 'GET', url: withPhoto.photo_url as string });
    assert.equal(photo.statusCode, 200);
  });
});

test('no game in lobby refuses join, quiz and me with the French message (E02-REQ-11)', async () => {
  await withApp(async ({ app }) => {
    const refused = await join(app, { player_uuid: UUID, name: 'Léa', avatar_id: 3 });
    assert.equal(refused.statusCode, 409);
    assert.equal(refused.json().error.code, 'NO_OPEN_GAME');
    assert.match(refused.json().error.message, /Aucune partie/);

    const quiz = await app.inject({ method: 'GET', url: '/api/game/quiz' });
    assert.equal(quiz.statusCode, 409);
    assert.equal(quiz.json().error.code, 'NO_OPEN_GAME');

    const me = await app.inject({ method: 'GET', url: `/api/players/me?player_uuid=${UUID}` });
    assert.equal(me.statusCode, 409);
  });
});

test('a refresh mid-game restores the seat instead of showing « aucune partie » (E03-REQ-24)', async () => {
  await withApp(async ({ app, dir }) => {
    const gameId = seedLobbyGame(dir);
    const seated = await join(app, { player_uuid: UUID, name: 'Léa', avatar_id: 3 });
    assert.equal(seated.statusCode, 201);
    // The host started: the game is running, the phone refreshes.
    new Database(joinPath(dir, 'quizz.db'))
      .prepare("UPDATE game SET status = 'running', phase = 'question' WHERE id = ?")
      .run(gameId);

    const me = await app.inject({ method: 'GET', url: `/api/players/me?player_uuid=${UUID}` });
    assert.equal(me.statusCode, 200, 'a running game still has a seat to restore');
    assert.equal((me.json() as PlayerMe).game_status, 'running');

    const quiz = await app.inject({ method: 'GET', url: '/api/game/quiz' });
    assert.equal(quiz.statusCode, 200, 'the mid-game preload serves the same quiz');

    // 2026-12-08 — a stranger arriving mid-game joins: the live question is
    // theirs to play, the past ones stand as misses (0 pts, no row).
    const late = await join(app, { player_uuid: '3fa85f64-5717-45c2-b3fc-2c963f66afa7', name: 'Zed', avatar_id: 4 });
    assert.equal(late.statusCode, 201, 'a running game takes the latecomer');

    // An unknown uuid still falls through to the join form (404, not 409).
    const stranger = await app.inject({
      method: 'GET',
      url: '/api/players/me?player_uuid=9f8d7e6c-5b4a-4c3d-8e2f-1a0b9c8d7e6f',
    });
    assert.equal(stranger.statusCode, 404);
  });
});

test('an ended game still restores the seat — the end screen needs the identity (E04-REQ-05)', async () => {
  await withApp(async ({ app, dir }) => {
    const gameId = seedLobbyGame(dir);
    await join(app, { player_uuid: UUID, name: 'Léa', avatar_id: 3 });
    new Database(joinPath(dir, 'quizz.db'))
      .prepare("UPDATE game SET status = 'ended', phase = 'podium' WHERE id = ?")
      .run(gameId);

    // The seat comes back with its status: the client routes on it and the
    // SSE podium replay seats the phone back on its rank.
    const me = await app.inject({ method: 'GET', url: `/api/players/me?player_uuid=${UUID}` });
    assert.equal(me.statusCode, 200);
    assert.equal(me.json().game_status, 'ended');
    assert.equal(me.json().name, 'Léa');
    const quiz = await app.inject({ method: 'GET', url: '/api/game/quiz' });
    assert.equal(quiz.statusCode, 409);
  });
});

test('the ready report flips the player to Prêt, unknown uuids are refused (E02-REQ-08)', async () => {
  await withApp(async ({ app, dir }) => {
    seedLobbyGame(dir);
    await join(app, { player_uuid: UUID, name: 'Léa', avatar_id: 3 });

    const ready = await app.inject({
      method: 'POST',
      url: '/api/players/me/ready',
      payload: { player_uuid: UUID },
    });
    assert.equal(ready.statusCode, 200);
    assert.equal((ready.json() as ParticipantView).ready, true);

    const me = await app.inject({ method: 'GET', url: `/api/players/me?player_uuid=${UUID}` });
    assert.equal((me.json() as { ready: boolean }).ready, true);

    const stranger = await app.inject({
      method: 'POST',
      url: '/api/players/me/ready',
      payload: { player_uuid: '6ec0bd7f-11c0-43da-975e-2a8ad9ebae0b' },
    });
    assert.equal(stranger.statusCode, 404);
    assert.equal(stranger.json().error.code, 'NOT_FOUND');
  });
});

test('invalid names, avatars and uuids get the JSON envelope (E02 contract rules)', async () => {
  await withApp(async ({ app, dir }) => {
    seedLobbyGame(dir);
    const cases: { body: Record<string, unknown>; code: string }[] = [
      { body: { player_uuid: 'not-a-uuid', name: 'Léa', avatar_id: 3 }, code: 'INVALID_UUID' },
      { body: { player_uuid: UUID, name: '', avatar_id: 3 }, code: 'INVALID_NAME' },
      { body: { player_uuid: UUID, name: 'x'.repeat(21), avatar_id: 3 }, code: 'INVALID_NAME' },
      { body: { player_uuid: UUID, name: 'Léa', avatar_id: 0 }, code: 'INVALID_AVATAR' },
      { body: { player_uuid: UUID, name: 'Léa', avatar_id: AVATAR_COUNT + 1 }, code: 'INVALID_AVATAR' },
      { body: { player_uuid: UUID, name: 'Léa', avatar_id: '3' }, code: 'INVALID_AVATAR' },
    ];
    for (const { body, code } of cases) {
      const res = await join(app, body);
      assert.equal(res.statusCode, 400, JSON.stringify(body));
      assert.equal(res.json().error.code, code);
    }
  });
});

test('a rejoin updates the row instead of duplicating it (contract identity.row)', async () => {
  await withApp(async ({ app, dir }) => {
    seedLobbyGame(dir);
    await join(app, { player_uuid: UUID, name: 'Léa', avatar_id: 3 });
    await app.inject({ method: 'POST', url: '/api/players/me/ready', payload: { player_uuid: UUID } });
    const rejoin = await join(app, { player_uuid: UUID, name: 'Léa V.', avatar_id: 7 });
    assert.equal(rejoin.statusCode, 201);

    const db = new Database(joinPath(dir, 'quizz.db'));
    try {
      const count = db.prepare('SELECT COUNT(*) AS n FROM participant').get() as { n: number };
      assert.equal(count.n, 1, 'one participant row per (game, uuid), never a duplicate');
      const row = db.prepare('SELECT name, avatar_id, ready FROM participant').get() as {
        name: string;
        avatar_id: number;
        ready: number;
      };
      assert.equal(row.name, 'Léa V.');
      assert.equal(row.avatar_id, 7);
      assert.equal(row.ready, 0, 'a rejoining client re-preloads before reporting ready (INV-1)');
    } finally {
      db.close();
    }
  });
});

test('a returning player restores by uuid — nothing retyped (E02-REQ-05, E02-REQ-10)', async () => {
  await withApp(async ({ app, dir }) => {
    const gameId = seedLobbyGame(dir);
    await join(app, { player_uuid: UUID, name: 'Léa', avatar_id: 3 });
    await app.inject({ method: 'POST', url: '/api/players/me/ready', payload: { player_uuid: UUID } });

    // The reload: one GET brings back identity and state — no join round-trip,
    // no form (E02-REQ-05). The lobby waits for the same participant (E02-REQ-10).
    const me = await app.inject({ method: 'GET', url: `/api/players/me?player_uuid=${UUID}` });
    assert.equal(me.statusCode, 200);
    assert.deepEqual(me.json(), {
      game_id: gameId,
      name: 'Léa',
      avatar_id: 3,
      ready: true,
      game_status: 'lobby',
    });
  });
});

test('an unknown uuid is a fresh visit: 404 on restore, then a normal join (E02-REQ-05)', async () => {
  await withApp(async ({ app, dir }) => {
    seedLobbyGame(dir);
    const stranger = '6ec0bd7f-11c0-43da-975e-2a8ad9ebae0b';
    const me = await app.inject({ method: 'GET', url: `/api/players/me?player_uuid=${stranger}` });
    assert.equal(me.statusCode, 404, 'a uuid the server never saw is not a ghost seat');
    assert.equal(me.json().error.code, 'NOT_FOUND');
    assert.match(me.json().error.message, /rejoint/, 'the message is French (INV-6)');

    // The same stored uuid then joins normally — no state to clean up first.
    const joined = await join(app, { player_uuid: stranger, name: 'Karim', avatar_id: 5 });
    assert.equal(joined.statusCode, 201);
    const db = new Database(joinPath(dir, 'quizz.db'));
    try {
      const count = db.prepare('SELECT COUNT(*) AS n FROM participant').get() as { n: number };
      assert.equal(count.n, 1);
    } finally {
      db.close();
    }
  });
});

/**
 * Drop recovery at the API level: the client vanishes mid-lobby, then returns.
 * Restore by uuid, a fresh EventSource (AD-3 — it reconnects by itself) sees
 * the same single row, and the re-ready keeps exactly one participant.
 */
test('after a simulated drop the returning client restores with no duplicate row (E02-REQ-10)', async () => {
  await withServer(async ({ app, base, dir }) => {
    const gameId = seedLobbyGame(dir);
    const post = (url: string, body: Record<string, unknown>) =>
      fetch(`${base}${url}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
    assert.equal((await post('/api/join', { player_uuid: UUID, name: 'Léa', avatar_id: 3 })).status, 201);
    assert.equal((await post('/api/players/me/ready', { player_uuid: UUID })).status, 200);

    // — the drop: the phone disappears, no more requests —

    const me = await fetch(`${base}/api/players/me?player_uuid=${UUID}`);
    assert.equal(me.status, 200, 'the restore answers before anything is retyped');
    assert.deepEqual(await me.json(), {
      game_id: gameId,
      name: 'Léa',
      avatar_id: 3,
      ready: true,
      game_status: 'lobby',
    });

    const controller = new AbortController();
    const stream = await fetch(`${base}/api/stream?player=${UUID}`, {
      signal: controller.signal,
      headers: { accept: 'text/event-stream' },
    });
    const events = sseReader(stream.body!);
    const initial = await within(nextEvent(events, 'roster'), 1000);
    assert.deepEqual(JSON.parse(initial.data) as RosterEvent, {
      players: [{ name: 'Léa', avatar_id: 3, ready: true }],
    });

    assert.equal((await post('/api/players/me/ready', { player_uuid: UUID })).status, 200, 'the re-ready is idempotent');
    controller.abort();

    const db = new Database(joinPath(dir, 'quizz.db'));
    try {
      const count = db.prepare('SELECT COUNT(*) AS n FROM participant').get() as { n: number };
      assert.equal(count.n, 1, 'the return upserts nothing — one row per (game, uuid)');
    } finally {
      db.close();
    }
  });
});

test('the avatar set is exactly the 24 contracted SVGs (E02-REQ-04)', () => {
  const avatars = joinPath(dirname(fileURLToPath(import.meta.url)), '../../public/avatars');
  const files = readdirSync(avatars).filter((f) => f.endsWith('.svg')).sort();
  assert.deepEqual(
    files,
    Array.from({ length: AVATAR_COUNT }, (_, i) => `a${String(i + 1).padStart(2, '0')}.svg`),
  );
  assert.equal(AVATAR_COUNT, 24);
  assert.equal(avatarUrl(3), '/avatars/a03.svg');
  assert.equal(avatarUrl(24), '/avatars/a24.svg');
});

/**
 * SSE needs a real socket — `inject` would wait for a stream that never ends.
 * Events must land within one second of join AND of ready (E02-REQ-09).
 */
test('roster events land on the stream within one second of join and of ready (E02-REQ-09)', async () => {
  await withServer(async ({ app, base, dir }) => {
    seedLobbyGame(dir);
    const controller = new AbortController();
    const stream = await fetch(`${base}/api/stream?player=${UUID}`, {
      signal: controller.signal,
      headers: { accept: 'text/event-stream' },
    });
    assert.equal(stream.status, 200);
    // Unbuffered-friendly (AD-3 / E02-REQ-14): proper type, no content-length.
    assert.match(stream.headers.get('content-type') ?? '', /^text\/event-stream/);
    assert.equal(stream.headers.get('content-length'), null);
    assert.equal(stream.headers.get('x-accel-buffering'), 'no');
    const events = sseReader(stream.body!);

    // First roster push on connect (players of the seeded game — none yet);
    // the E03 `game` snapshot is sent before it on every connection.
    const initial = await within(nextEvent(events, 'roster'), 1000);
    assert.equal((JSON.parse(initial.data) as RosterEvent).players.length, 0);

    let startedAt = Date.now();
    const joined = await fetch(`${base}/api/join`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ player_uuid: UUID, name: 'Léa', avatar_id: 3 }),
    });
    assert.equal(joined.status, 201);
    const joinEvent = await within(nextEvent(events, 'roster'), 1000);
    assert.ok(Date.now() - startedAt < 1000, 'the roster push must follow the join within 1 s');
    assert.equal(joinEvent.event, 'roster');
    const joinRoster = JSON.parse(joinEvent.data) as RosterEvent;
    assert.deepEqual(joinRoster.players, [{ name: 'Léa', avatar_id: 3, ready: false }]);

    startedAt = Date.now();
    const ready = await fetch(`${base}/api/players/me/ready`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ player_uuid: UUID }),
    });
    assert.equal(ready.status, 200);
    const readyEvent = await within(nextEvent(events, 'roster'), 1000);
    assert.ok(Date.now() - startedAt < 1000, 'the roster push must follow the ready report within 1 s');
    const readyRoster = JSON.parse(readyEvent.data) as RosterEvent;
    assert.deepEqual(readyRoster.players, [{ name: 'Léa', avatar_id: 3, ready: true }]);

    controller.abort();
  });
});

async function withServer(fn: (ctx: { app: Ctx['app']; base: string; dir: string }) => Promise<void>): Promise<void> {
  const dir = mkdtempSync(joinPath(tmpdir(), 'quizz-livit-sse-'));
  const app = await buildApp({ dataDir: dir, adminPassword: PASSWORD, webDist: null });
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

/** Rejects if the event takes longer than `ms` — the one-second contract. */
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
function sseReader(body: ReadableStream<Uint8Array>): { next(): Promise<{ event: string; data: string }> } {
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

/** The next event with the given name, skipping any others (e.g. the `game` snapshot). */
async function nextEvent(
  reader: ReturnType<typeof sseReader>,
  name: string,
): Promise<{ event: string; data: string }> {
  for (;;) {
    const event = await reader.next();
    if (event.event === name) return event;
  }
}
