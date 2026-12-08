import type { FastifyInstance } from 'fastify';
import { randomBytes } from 'node:crypto';
import type { Database } from 'better-sqlite3';
import { logInfo, recentLogLines, clearLogLines } from './logger.ts';
import { questionsRoutes, readId } from './questions.ts';

// E01-REQ-20: max 10 login attempts per minute, per client IP.
const THROTTLE_MAX_ATTEMPTS = 10;
const THROTTLE_WINDOW_MS = 60_000;

const QUIZ_COLUMNS = 'id, name, created_at, updated_at';

const isoNow = () => new Date().toISOString();

interface Attempt {
  count: number;
  start: number;
}

export interface AdminOptions {
  db: Database;
  adminPassword: string;
}

/**
 * The one session check — shared with the host routes (live.ts) and the host
 * stream (join.ts): since 2026-12-08 the admin is the only host (Hugo).
 */
export const sessionValid = (db: Database, sid: string | undefined): boolean =>
  sid !== undefined && db.prepare('SELECT 1 FROM session WHERE sid = ?').get(sid) !== undefined;

/**
 * Admin module (E01): shared-password gate + quiz endpoints of this story.
 * Encapsulated as a plugin so the auth preHandler guards only these routes —
 * media and future player routes stay open (epic boundary).
 *
 * Sessions live in SQLite (the `session` table): every merge deploys a new
 * container and an in-memory Set used to log the admin out mid-editing.
 * The throttle window stays in memory: one process, worst case it resets on
 * a deploy — a 10/min cap is not a security boundary worth persisting.
 */
export async function adminRoutes(app: FastifyInstance, opts: AdminOptions): Promise<void> {
  const { db, adminPassword } = opts;
  const attempts = new Map<string, Attempt>();

  app.addHook('preHandler', async (req, reply) => {
    if (req.method === 'POST' && req.url === '/admin/login') return;
    // The logs hatch is deliberately public: pulling it mid-evening must not
    // need a login dance, and it leaks nothing but the ring buffer.
    if ((req.method === 'GET' || req.method === 'DELETE') && req.url === '/admin/logs') return;
    if (!sessionValid(db, req.cookies.sid)) {
      await reply.code(401).send({
        error: { code: 'UNAUTHORIZED', message: 'Connecte-toi pour accéder à cet espace.' },
      });
    }
  });

  // E01-REQ-01, E01-REQ-02, E01-REQ-20 — POST /admin/login, per contract.yaml.
  app.post('/admin/login', async (req, reply) => {
    const now = Date.now();
    let attempt = attempts.get(req.ip);
    if (!attempt || now - attempt.start >= THROTTLE_WINDOW_MS) {
      attempt = { count: 0, start: now };
      attempts.set(req.ip, attempt);
    }
    attempt.count += 1;
    if (attempt.count > THROTTLE_MAX_ATTEMPTS) {
      return reply.code(429).send({
        error: {
          code: 'TOO_MANY_ATTEMPTS',
          message: 'Trop de tentatives. Réessaie dans une minute.',
        },
      });
    }

    const body = (req.body ?? {}) as { password?: unknown };
    if (body.password !== adminPassword) {
      logInfo('admin login failed', { ip: req.ip });
      return reply.code(401).send({
        error: { code: 'INVALID_PASSWORD', message: 'Mot de passe incorrect.' },
      });
    }

    const sid = randomBytes(32).toString('hex');
    db.prepare('INSERT INTO session (sid, created_at) VALUES (?, ?)').run(sid, isoNow());
    logInfo('admin login ok', { ip: req.ip });
    return reply
      .setCookie('sid', sid, { httpOnly: true, sameSite: 'lax', path: '/' })
      .code(200)
      .send({ ok: true });
  });

  // The evening's diagnosis hatch: the last log lines (ring buffer), public
  // on purpose. Passwords and secrets are scrubbed at emission (logger.ts).
  app.get('/admin/logs', async () => {
    return { lines: recentLogLines() };
  });

  // The discreet broom in the admin UI: empty the buffer, one marker stays.
  app.delete('/admin/logs', async () => {
    clearLogLines();
    logInfo('logs cleared');
    return { ok: true };
  });

  // E01-REQ-04 — list every quiz by name. A browser navigation to the API
  // path (someone refreshing /admin/quizzes) gets the SPA list view instead:
  // same client route renders it, while API clients keep their JSON.
  app.get('/admin/quizzes', async (req, reply) => {
    if ((req.headers.accept ?? '').includes('text/html')) {
      return reply.redirect('/admin');
    }
    return db.prepare(`SELECT ${QUIZ_COLUMNS} FROM quiz ORDER BY created_at DESC, id DESC`).all();
  });

  // E01-REQ-03 — create a named quiz.
  app.post('/admin/quizzes', async (req, reply) => {
    const body = (req.body ?? {}) as { name?: unknown };
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (!name) {
      return reply.code(400).send({
        error: { code: 'INVALID_NAME', message: 'Donne un nom à ton quiz.' },
      });
    }
    const now = isoNow();
    const result = db
      .prepare('INSERT INTO quiz (name, created_at, updated_at) VALUES (?, ?, ?)')
      .run(name, now, now);
    return reply.code(201).send(
      db.prepare(`SELECT ${QUIZ_COLUMNS} FROM quiz WHERE id = ?`).get(result.lastInsertRowid),
    );
  });

  // E01-REQ-05 — rename a quiz (same validation as create).
  app.patch('/admin/quizzes/:quizId', async (req, reply) => {
    const quizId = readId((req.params as { quizId: string }).quizId);
    const existing =
      quizId !== null
        ? (db.prepare('SELECT id FROM quiz WHERE id = ?').get(quizId) as { id: number } | undefined)
        : undefined;
    if (!existing) {
      return reply.code(404).send({
        error: { code: 'NOT_FOUND', message: 'Quiz introuvable.' },
      });
    }
    const body = (req.body ?? {}) as { name?: unknown };
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (!name) {
      return reply.code(400).send({
        error: { code: 'INVALID_NAME', message: 'Donne un nom à ton quiz.' },
      });
    }
    db.prepare('UPDATE quiz SET name = ?, updated_at = ? WHERE id = ?').run(name, isoNow(), quizId);
    return db.prepare(`SELECT ${QUIZ_COLUMNS} FROM quiz WHERE id = ?`).get(quizId);
  });

  // E01-REQ-06 — deep copy: questions keep their order, photo BLOBs and marks;
  // choices keep their order and correct flag. One transaction, new ids.
  app.post('/admin/quizzes/:quizId/duplicate', async (req, reply) => {
    const quizId = readId((req.params as { quizId: string }).quizId);
    const source =
      quizId !== null
        ? (db.prepare('SELECT name FROM quiz WHERE id = ?').get(quizId) as
            | { name: string }
            | undefined)
        : undefined;
    if (!source) {
      return reply.code(404).send({
        error: { code: 'NOT_FOUND', message: 'Quiz introuvable.' },
      });
    }
    const copyId = db.transaction(() => {
      const now = isoNow();
      const copy = db
        .prepare('INSERT INTO quiz (name, created_at, updated_at) VALUES (?, ?, ?)')
        .run(`Copie de ${source.name}`, now, now);
      const newQuizId = Number(copy.lastInsertRowid);
      const insertQuestion = db.prepare(
        'INSERT INTO question (quiz_id, position, text, photo, created_at) VALUES (?, ?, ?, ?, ?)',
      );
      const insertChoice = db.prepare(
        'INSERT INTO choice (question_id, position, text, is_correct) VALUES (?, ?, ?, ?)',
      );
      const questions = db
        .prepare(
          'SELECT id, position, text, photo, created_at FROM question WHERE quiz_id = ? ORDER BY position',
        )
        .all(quizId) as {
        id: number;
        position: number;
        text: string;
        photo: Buffer | null;
        created_at: string;
      }[];
      for (const q of questions) {
        const newQuestion = insertQuestion.run(newQuizId, q.position, q.text, q.photo, q.created_at);
        const newQuestionId = Number(newQuestion.lastInsertRowid);
        const choices = db
          .prepare('SELECT position, text, is_correct FROM choice WHERE question_id = ? ORDER BY position')
          .all(q.id) as { position: number; text: string; is_correct: number }[];
        for (const c of choices) {
          insertChoice.run(newQuestionId, c.position, c.text, c.is_correct);
        }
      }
      return newQuizId;
    })();
    return reply.code(201).send(
      db.prepare(`SELECT ${QUIZ_COLUMNS} FROM quiz WHERE id = ?`).get(copyId),
    );
  });

  // E01-REQ-08 — delete the quiz; questions, choices and photos cascade
  // (foreign_keys ON in db.ts).
  app.delete('/admin/quizzes/:quizId', async (req, reply) => {
    const quizId = readId((req.params as { quizId: string }).quizId);
    const info = quizId !== null ? db.prepare('DELETE FROM quiz WHERE id = ?').run(quizId) : null;
    if (!info || info.changes === 0) {
      return reply.code(404).send({
        error: { code: 'NOT_FOUND', message: 'Quiz introuvable.' },
      });
    }
    return reply.code(204).send();
  });

  // Question endpoints (E01-S2) — registered inside this scope so the auth
  // preHandler above guards them too.
  await app.register(questionsRoutes, { db });
}
