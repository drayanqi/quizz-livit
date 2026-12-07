import Fastify, { type FastifyError, type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import fastifyStatic from '@fastify/static';
import { existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from './db.ts';
import { initLogger, logError, logInfo } from './logger.ts';
import { adminRoutes } from './admin.ts';
import { mediaRoutes } from './questions.ts';
import { joinRoutes } from './join.ts';
import { liveRoutes, restoreLiveGame } from './live.ts';
import { recapRoutes } from './recap.ts';
import { createStreamHub } from './stream.ts';

const WEB_DIST_DEFAULT = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../dist/web',
);

export interface AppOptions {
  /** Directory holding the SQLite file (created if missing) — env DATA_DIR. */
  dataDir: string;
  /** Shared admin password — env ADMIN_PASSWORD. */
  adminPassword: string;
  /** SPA build directory; pass null to skip static serving (tests). */
  webDist?: string | null;
}

/**
 * Builds the one app process (AD-2, AD-4): Fastify serves the API and the
 * built React SPA from the same instance. Kept as a factory so tests inject
 * a temp data dir and no static root.
 */
export async function buildApp(opts: AppOptions): Promise<FastifyInstance> {
  // trustProxy: the app is only reachable through the VPS nginx edge
  // (compose maps 127.0.0.1:3210), so X-Forwarded-For carries the real
  // client IP — without it the login throttle would be one global bucket.
  const app = Fastify({ logger: false, trustProxy: true });
  // The password must never reach a log line (body, envelope, whatever).
  initLogger([opts.adminPassword]);
  const db = openDb(opts.dataDir);

  // One line per request — method, url, status, duration. SSE responses are
  // hijacked and bypass this hook: the stream route logs its own lines.
  app.addHook('onResponse', async (request, reply) => {
    logInfo(`${request.method} ${request.url} -> ${reply.statusCode}`, `${Math.round(reply.elapsedTime)}ms`);
  });
  // Thrown errors keep the default envelope (reply.send(err) delegates to
  // Fastify's default handler) — but they land in the ring buffer with a stack.
  app.setErrorHandler((err, request, reply) => {
    logError(`${request.method} ${request.url} handler error`, err);
    reply.send(err);
  });
  const webDist = opts.webDist === undefined ? WEB_DIST_DEFAULT : opts.webDist;

  await app.register(cookie);
  await app.register(adminRoutes, { db, adminPassword: opts.adminPassword });
  // Photos are public (INV-1 lobby preload) — outside the admin scope, no cookie.
  await app.register(mediaRoutes, { db });
  // One SSE hub shared by the join (E02) and live (E03) modules — one
  // EventSource per client carries roster AND game events (AD-3).
  const hub = createStreamHub(db);
  // Player join/lobby routes (E02) — unauthenticated by design (INV-5).
  await app.register(joinRoutes, { db, hub });
  // Live game routes (E03) — host token on the mutating calls (E03-REQ-19).
  await app.register(liveRoutes, { db, hub });
  // Recap read path (E04) — derivation only from recorded answers, no writes.
  await app.register(recapRoutes, { db });
  // AD-4 restore — a question whose window elapsed while the process was down
  // reveals at once (E03-REQ-23). Nobody is connected at startup; clients pick
  // the state up through the connect snapshot + reveal replay.
  restoreLiveGame(db, hub);

  app.get('/health', async (_req, reply) => {
    return reply.type('text/plain').code(200).send('OK');
  });

  // The bare domain confused the room: players are the primary audience, and
  // they scan the QR — send them straight to /play (E03).
  app.get('/', async (_req, reply) => reply.redirect('/play'));

  if (webDist && existsSync(webDist)) {
    await app.register(fastifyStatic, { root: webDist });
  }

  // Unmatched browser navigations get the SPA (client-side routes like
  // /admin/quiz/12); everything else gets the JSON error envelope.
  app.setNotFoundHandler((req, reply) => {
    if (
      webDist &&
      existsSync(webDist) &&
      req.method === 'GET' &&
      (req.headers.accept ?? '').includes('text/html')
    ) {
      return reply.sendFile('index.html');
    }
    return reply.code(404).send({
      error: { code: 'NOT_FOUND', message: 'Page introuvable.' },
    });
  });

  // Spine convention: JSON envelope on every non-2xx API response.
  app.setErrorHandler((rawError, _req, reply) => {
    const err = rawError as FastifyError;
    const status = err.statusCode ?? 500;
    const message =
      status >= 500 ? 'Erreur inattendue.' : err.message || 'Requête invalide.';
    return reply.code(status).send({
      error: {
        code: status >= 500 ? 'INTERNAL_ERROR' : 'BAD_REQUEST',
        message,
      },
    });
  });

  app.addHook('onClose', () => {
    hub.close();
    db.close();
  });
  return app;
}
