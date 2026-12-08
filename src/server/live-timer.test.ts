// The server-side reveal timer (2026-12-08 resilience) — end to end. The
// window is shrunk via env BEFORE any import: node --test gives this file
// its own process, so the override cannot leak into the other suites. The
// real setTimeout fires — no mocks on the path under test.
process.env.QUESTION_DURATION_MS = '500';

const { buildApp } = await import('./app.ts');
const { QUESTION_DURATION_MS } = await import('../shared/types.ts');

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join as joinPath } from 'node:path';
import Database from 'better-sqlite3';

const PASSWORD = 'mot-de-passe-soiree';
const SESSION_SID = 'test-session';
const hostCookies = { sid: SESSION_SID };
const hostHeaders = { accept: 'text/event-stream', cookie: `sid=${SESSION_SID}` };

function tempDir(prefix: string): string {
  return mkdtempSync(joinPath(tmpdir(), prefix));
}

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

/** Seeds a quiz with one question (correct = choice 1). */
function seedQuiz(dir: string): number {
  const db = new Database(joinPath(dir, 'quizz.db'));
  try {
    const now = new Date().toISOString();
    const quiz = db
      .prepare('INSERT INTO quiz (name, created_at, updated_at) VALUES (?, ?, ?)')
      .run('Quiz timer', now, now);
    const quizId = Number(quiz.lastInsertRowid);
    const q = db
      .prepare('INSERT INTO question (quiz_id, position, text, photo, created_at) VALUES (?, 1, ?, NULL, ?)')
      .run(quizId, 'La question', now);
    for (let j = 1; j <= 4; j += 1) {
      db.prepare('INSERT INTO choice (question_id, position, text, is_correct) VALUES (?, ?, ?, ?)').run(
        Number(q.lastInsertRowid),
        j,
        `Réponse ${j}`,
        j === 1 ? 1 : 0,
      );
    }
    return quizId;
  } finally {
    db.close();
  }
}

function gameRow(dir: string): { phase: string; status: string } {
  const db = new Database(joinPath(dir, 'quizz.db'));
  try {
    return db
      .prepare('SELECT status, phase FROM game ORDER BY id DESC LIMIT 1')
      .get() as { phase: string; status: string };
  } finally {
    db.close();
  }
}

async function withServer(
  fn: (ctx: { app: Awaited<ReturnType<typeof buildApp>>; base: string; dir: string }) => Promise<void>,
): Promise<void> {
  const dir = tempDir('quizz-livit-timer-');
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

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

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
          if (event === undefined) continue;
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

assert.equal(QUESTION_DURATION_MS, 500, 'the env override must reach the app');

test('the server reveals by itself when the window elapses — no client needed (2026-12-08)', async () => {
  await withServer(async ({ app, dir }) => {
    const quizId = seedQuiz(dir);
    await app.inject({ method: 'POST', url: '/api/host/game', payload: { quiz_id: quizId }, cookies: hostCookies });
    await app.inject({ method: 'POST', url: '/api/host/game/start', cookies: hostCookies });
    assert.equal(gameRow(dir).phase, 'question');

    // The host screen never advances: the armed server timer is the net.
    await sleep(QUESTION_DURATION_MS + 1_200);
    assert.equal(gameRow(dir).phase, 'reveal', 'the server revealed on its own');
    const view = (
      await app.inject({ method: 'GET', url: '/api/host/game', cookies: hostCookies })
    ).json() as { correct_choice_id?: number };
    assert.ok(view.correct_choice_id, 'INV-3 — the correct choice rode the reveal');
  });
});

test('the reveal fires exactly once — the timer no-ops behind the host advance (2026-12-08)', async () => {
  await withServer(async ({ app, base, dir }) => {
    const quizId = seedQuiz(dir);
    await app.inject({ method: 'POST', url: '/api/host/game', payload: { quiz_id: quizId }, cookies: hostCookies });
    await app.inject({ method: 'POST', url: '/api/host/game/start', cookies: hostCookies });

    const controller = new AbortController();
    try {
      const stream = await fetch(`${base}/api/stream?role=host`, {
        signal: controller.signal,
        headers: hostHeaders,
      });
      const events = sseReader(stream.body!);
      await within(nextEvent(events, 'game'), 1000);

      // The host advance wins the race; the timer is still armed behind it.
      await app.inject({ method: 'POST', url: '/api/host/game/advance', cookies: hostCookies });
      await within(nextEvent(events, 'reveal'), 1000);
      await sleep(QUESTION_DURATION_MS + 1_200);
      await assert.rejects(
        within(nextEvent(events, 'reveal'), 500),
        'exactly one reveal — the armed timer bailed on the phase',
      );
      assert.equal(gameRow(dir).phase, 'reveal');
    } finally {
      controller.abort();
    }
  });
});

test('after a restart the re-armed window still reveals by itself — the incident, replayed', async () => {
  const dir = tempDir('quizz-livit-timer-restart-');
  const appA = await buildApp({ dataDir: dir, adminPassword: PASSWORD, webDist: null });
  seedSession(dir);
  const quizId = seedQuiz(dir);
  await appA.inject({ method: 'POST', url: '/api/host/game', payload: { quiz_id: quizId }, cookies: hostCookies });
  await appA.inject({ method: 'POST', url: '/api/host/game/start', cookies: hostCookies });
  await appA.close();

  // The restart re-arms a full window and re-arms the timer with it.
  const appB = await buildApp({ dataDir: dir, adminPassword: PASSWORD, webDist: null });
  await appB.listen({ port: 0, host: '127.0.0.1' });
  try {
    assert.equal(gameRow(dir).phase, 'question', 'the question resumed from 0');
    await sleep(QUESTION_DURATION_MS + 1_200);
    assert.equal(gameRow(dir).phase, 'reveal', 'the re-armed timer revealed — no host action');
  } finally {
    await appB.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
