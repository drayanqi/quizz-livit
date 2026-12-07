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

test('correct password opens a session and the quiz list (E01-REQ-01)', async () => {
  await withApp(async ({ app }) => {
    const res = await login(app, PASSWORD);
    assert.equal(res.statusCode, 200);
    const sid = res.cookies.find((c) => c.name === 'sid');
    assert.ok(sid, 'login must set a session cookie');
    assert.equal(sid.httpOnly, true);
    assert.equal(sid.sameSite, 'Lax');

    const list = await app.inject({
      method: 'GET',
      url: '/admin/quizzes',
      headers: { cookie: `sid=${sid.value}` },
    });
    assert.equal(list.statusCode, 200);
    assert.deepEqual(list.json(), []);
  });
});

test('wrong password returns the error envelope and no session (E01-REQ-02)', async () => {
  await withApp(async ({ app }) => {
    const res = await login(app, 'faux');
    assert.equal(res.statusCode, 401);
    assert.equal(res.headers['set-cookie'], undefined);
    const body = res.json();
    assert.equal(body.error.code, 'INVALID_PASSWORD');
    assert.ok(body.error.message.length > 0, 'the gate needs a French inline message');

    const list = await app.inject({ method: 'GET', url: '/admin/quizzes' });
    assert.equal(list.statusCode, 401);
    assert.equal(list.json().error.code, 'UNAUTHORIZED');
  });
});

test('an 11th attempt within one minute is refused (E01-REQ-20)', async () => {
  await withApp(async ({ app }) => {
    let refused: Awaited<ReturnType<typeof login>> | null = null;
    for (let i = 1; i <= 11; i += 1) {
      refused = await login(app, `essai-${i}`);
      if (refused.statusCode === 429) {
        assert.equal(i, 11, 'attempts 1..10 must pass the throttle, the 11th must not');
        break;
      }
    }
    assert.ok(refused && refused.statusCode === 429, 'the 11th attempt must be refused');
    assert.equal(refused.json().error.code, 'TOO_MANY_ATTEMPTS');

    // Even the correct password is refused until the window resets.
    const correct = await login(app, PASSWORD);
    assert.equal(correct.statusCode, 429);
  });
});

test('creating a quiz persists it and the list shows it by name (E01-REQ-03, E01-REQ-04)', async () => {
  await withApp(async ({ app }) => {
    const cookie = await sessionCookie(app);
    const created = await app.inject({
      method: 'POST',
      url: '/admin/quizzes',
      headers: { cookie },
      payload: { name: 'Quiz de la soirée' },
    });
    assert.equal(created.statusCode, 201);
    const quiz = created.json();
    assert.ok(Number.isInteger(quiz.id) && quiz.id > 0);
    assert.equal(quiz.name, 'Quiz de la soirée');
    assert.match(quiz.created_at, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/);
    assert.match(quiz.updated_at, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/);

    const list = await app.inject({
      method: 'GET',
      url: '/admin/quizzes',
      headers: { cookie },
    });
    assert.equal(list.statusCode, 200);
    assert.deepEqual(list.json(), [quiz]);
  });
});

test('a blank quiz name is refused with the error envelope (E01-REQ-03)', async () => {
  await withApp(async ({ app }) => {
    const cookie = await sessionCookie(app);
    for (const name of ['', '   ']) {
      const res = await app.inject({
        method: 'POST',
        url: '/admin/quizzes',
        headers: { cookie },
        payload: { name },
      });
      assert.equal(res.statusCode, 400);
      assert.equal(res.json().error.code, 'INVALID_NAME');
    }
  });
});

test('GET /health returns 200 OK without a session', async () => {
  await withApp(async ({ app }) => {
    const res = await app.inject({ method: 'GET', url: '/health' });
    assert.equal(res.statusCode, 200);
    assert.equal(res.body, 'OK');
  });
});

test('a session survives an app restart — SQLite-backed, not in-memory', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'quizz-livit-test-'));
  try {
    const first = await buildApp({ dataDir: dir, adminPassword: PASSWORD, webDist: null });
    const cookie = await sessionCookie(first);
    await first.close();

    // A new container = a new process on the same volume: the admin must not
    // have to re-login (deploys happen between two question edits).
    const second = await buildApp({ dataDir: dir, adminPassword: PASSWORD, webDist: null });
    const res = await second.inject({ url: '/admin/quizzes', headers: { cookie } });
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.json(), []);
    await second.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a browser refresh on the API list path lands on the SPA view, API clients get JSON', async () => {
  await withApp(async ({ app }) => {
    const cookie = await sessionCookie(app);
    const browser = await app.inject({
      url: '/admin/quizzes',
      headers: { cookie, accept: 'text/html,application/xhtml+xml' },
    });
    assert.equal(browser.statusCode, 302);
    assert.equal(browser.headers.location, '/admin');

    const api = await app.inject({ url: '/admin/quizzes', headers: { cookie } });
    assert.equal(api.statusCode, 200);
    assert.deepEqual(api.json(), []);
  });
});

test('the logs hatch: client intake, public pull, discreet broom (evening diagnostics)', async () => {
  await withApp(async ({ app }) => {
    // No session, no problem — the hatch is deliberately public.
    const beacon = await app.inject({
      method: 'POST',
      url: '/api/client-logs',
      payload: { lines: ['network fail /api/join'] },
    });
    assert.equal(beacon.statusCode, 200);

    const pulled = await app.inject({ method: 'GET', url: '/admin/logs' });
    assert.equal(pulled.statusCode, 200);
    assert.ok(
      pulled.json().lines.some((line: string) => line.includes('client network fail /api/join')),
      'the client line reaches the ring buffer',
    );

    // Junk is refused, oversize/flood is capped — the hatch is not a spam vector.
    const junk = await app.inject({ method: 'POST', url: '/api/client-logs', payload: { lines: 'nope' } });
    assert.equal(junk.statusCode, 400);
    const flood = await app.inject({
      method: 'POST',
      url: '/api/client-logs',
      payload: { lines: Array.from({ length: 50 }, (_, i) => `spam ${i}`) },
    });
    assert.equal(flood.statusCode, 200);
    const after = await app.inject({ method: 'GET', url: '/admin/logs' });
    const spamLines = after.json().lines.filter((line: string) => line.includes('spam'));
    assert.ok(spamLines.length <= 20, 'at most 20 client lines per beacon');

    // The broom empties the buffer; the marker stays — request lines logged
    // after it are expected, what must be gone is everything before.
    const broom = await app.inject({ method: 'DELETE', url: '/admin/logs' });
    assert.equal(broom.statusCode, 200);
    const cleared = await app.inject({ method: 'GET', url: '/admin/logs' });
    const lines = cleared.json().lines as string[];
    assert.equal(lines.some((line) => line.includes('client network fail')), false, 'pre-clear lines are gone');
    assert.equal(lines.some((line) => line.includes('spam')), false);
    assert.ok(lines.some((line) => line.includes('logs cleared')), 'one marker line remains');

    // The password never reaches a line, whatever happened above.
    assert.equal(JSON.stringify(lines).includes(PASSWORD), false);
  });
});
