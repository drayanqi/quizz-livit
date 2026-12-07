import type { FastifyInstance } from 'fastify';
import { randomBytes } from 'node:crypto';
import type { Database } from 'better-sqlite3';
import { questionsRoutes } from './questions.ts';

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
 * Admin module (E01): shared-password gate + quiz endpoints of this story.
 * Encapsulated as a plugin so the auth preHandler guards only these routes —
 * media and future player routes stay open (epic boundary).
 *
 * Sessions and throttle windows live in memory: one process, one evening
 * (AD-4). A restart costs the admin one re-login — accepted.
 */
export async function adminRoutes(app: FastifyInstance, opts: AdminOptions): Promise<void> {
  const { db, adminPassword } = opts;
  const sessions = new Set<string>();
  const attempts = new Map<string, Attempt>();

  app.addHook('preHandler', async (req, reply) => {
    if (req.method === 'POST' && req.url === '/admin/login') return;
    const sid = req.cookies.sid;
    if (!sid || !sessions.has(sid)) {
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
      return reply.code(401).send({
        error: { code: 'INVALID_PASSWORD', message: 'Mot de passe incorrect.' },
      });
    }

    const sid = randomBytes(32).toString('hex');
    sessions.add(sid);
    return reply
      .setCookie('sid', sid, { httpOnly: true, sameSite: 'lax', path: '/' })
      .code(200)
      .send({ ok: true });
  });

  // E01-REQ-04 — list every quiz by name.
  app.get('/admin/quizzes', async () => {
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

  // Question endpoints (E01-S2) — registered inside this scope so the auth
  // preHandler above guards them too.
  await app.register(questionsRoutes, { db });
}
