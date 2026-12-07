import type { FastifyInstance } from 'fastify';
import type { Database } from 'better-sqlite3';
import type { ServerResponse } from 'node:http';
import { AVATAR_COUNT, PLAYER_UUID_RE } from '../shared/types.ts';

// E02 contract rules: name is required, 1..20 characters, no moderation.
const NAME_MAX = 20;
// AD-3 — one SSE connection per client; a comment ping keeps idle proxies
// (nginx default proxy_read_timeout 60s) from eating a silent lobby stream.
const PING_INTERVAL_MS = 25_000;

const isoNow = () => new Date().toISOString();

const noOpenGame = {
  status: 409,
  body: {
    error: {
      code: 'NO_OPEN_GAME',
      message: 'Aucune partie n’est ouverte pour l’instant. Reviens dans quelques secondes !',
    },
  },
} as const;

/** The game waiting for players (INV-4: at most one game at a time). */
function lobbyGame(db: Database): { id: number; quiz_id: number; status: string } | undefined {
  return db
    .prepare("SELECT id, quiz_id, status FROM game WHERE status = 'lobby' ORDER BY id DESC LIMIT 1")
    .get() as { id: number; quiz_id: number; status: string } | undefined;
}

/**
 * Join module (E02): participant identity, join/ready/restore API, the quiz
 * preload payload and the one SSE transport (AD-3). Unauthenticated by design —
 * players are their localStorage UUID (INV-5); the admin guard never sees
 * these routes (plugin scope, like media).
 */
export async function joinRoutes(app: FastifyInstance, opts: { db: Database }): Promise<void> {
  const { db } = opts;

  // The hub: one hijacked raw response per connected client. E03's game
  // events ride the same set (this story owns the transport).
  const clients = new Set<ServerResponse>();

  const send = (raw: ServerResponse, chunk: string): void => {
    try {
      raw.write(chunk);
    } catch {
      clients.delete(raw); // socket already gone; the close handler catches the rest
    }
  };

  const rosterChunk = (db_: Database, gameId: number): string => {
    const players = (
      db_
        .prepare(
          'SELECT name, avatar_id, ready FROM participant WHERE game_id = ? ORDER BY joined_at, id',
        )
        .all(gameId) as { name: string; avatar_id: number; ready: number }[]
    ).map((p) => ({ name: p.name, avatar_id: p.avatar_id, ready: p.ready === 1 }));
    return `event: roster\ndata: ${JSON.stringify({ players })}\n\n`;
  };

  // E02-REQ-09 — the push happens the moment the row changes: well under one second.
  const broadcastRoster = (gameId: number): void => {
    if (clients.size === 0) return;
    const chunk = rosterChunk(db, gameId);
    for (const raw of clients) send(raw, chunk);
  };

  const ping = setInterval(() => {
    for (const raw of clients) send(raw, ':ping\n\n');
  }, PING_INTERVAL_MS);
  ping.unref();

  app.addHook('onClose', async () => {
    clearInterval(ping);
    for (const raw of clients) {
      try {
        raw.end();
      } catch {
        // already gone
      }
    }
    clients.clear();
  });

  // AD-3 / E02-REQ-14 — the stream itself must be unbuffered-friendly: proper
  // content-type, no content-length, flushed headers. The vhost sets
  // `proxy_buffering off;`; `x-accel-buffering: no` keeps any other
  // intermediary from buffering it anyway.
  app.get('/api/stream', async (req, reply) => {
    const query = (req.query ?? {}) as { player?: string; role?: string };
    const isHost = query.role === 'host';
    const isPlayer = typeof query.player === 'string' && PLAYER_UUID_RE.test(query.player);
    if (!isHost && !isPlayer) {
      return reply.code(400).send({
        error: { code: 'INVALID_STREAM_CLIENT', message: 'Flux indisponible.' },
      });
    }
    reply.hijack();
    const raw = reply.raw;
    raw.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    });
    raw.flushHeaders();
    clients.add(raw);
    raw.write('retry: 1000\n\n');
    // New connections get the current roster at once: EventSource cannot
    // replay a broadcast that fired before it connected.
    const game = lobbyGame(db);
    if (game) send(raw, rosterChunk(db, game.id));
    req.raw.on('close', () => {
      clients.delete(raw);
    });
  });

  // E02-REQ-03 — one call seats the player: upsert on (game_id, player_uuid),
  // a rejoin never duplicates (contract identity.row).
  app.post('/api/join', async (req, reply) => {
    const game = lobbyGame(db);
    if (!game) {
      return reply.code(noOpenGame.status).send(noOpenGame.body);
    }
    const body = (req.body ?? {}) as { player_uuid?: unknown; name?: unknown; avatar_id?: unknown };
    const playerUuid = typeof body.player_uuid === 'string' ? body.player_uuid : '';
    if (!PLAYER_UUID_RE.test(playerUuid)) {
      return reply.code(400).send({
        error: { code: 'INVALID_UUID', message: 'Identifiant de joueur invalide.' },
      });
    }
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (!name || name.length > NAME_MAX) {
      return reply.code(400).send({
        error: { code: 'INVALID_NAME', message: `Choisis un pseudo de 1 à ${NAME_MAX} caractères.` },
      });
    }
    const avatarId = body.avatar_id;
    if (typeof avatarId !== 'number' || !Number.isInteger(avatarId) || avatarId < 1 || avatarId > AVATAR_COUNT) {
      return reply.code(400).send({
        error: { code: 'INVALID_AVATAR', message: 'Choisis un avatar.' },
      });
    }
    // ready resets on rejoin: the client reloads and must re-report ready
    // after its preload (INV-1 — never faked by a timer).
    db.prepare(
      `INSERT INTO participant (game_id, player_uuid, name, avatar_id, ready, joined_at)
       VALUES (?, ?, ?, ?, 0, ?)
       ON CONFLICT (game_id, player_uuid)
       DO UPDATE SET name = excluded.name, avatar_id = excluded.avatar_id, ready = 0, joined_at = excluded.joined_at`,
    ).run(game.id, playerUuid, name, avatarId, isoNow());
    broadcastRoster(game.id);
    return reply.code(201).send(
      participantView(db, game.id, playerUuid),
    );
  });

  // E02-REQ-08 / INV-1 — the client calls this only after its preload settled.
  app.post('/api/players/me/ready', async (req, reply) => {
    const body = (req.body ?? {}) as { player_uuid?: unknown };
    const playerUuid = typeof body.player_uuid === 'string' ? body.player_uuid : '';
    if (!PLAYER_UUID_RE.test(playerUuid)) {
      return reply.code(400).send({
        error: { code: 'INVALID_UUID', message: 'Identifiant de joueur invalide.' },
      });
    }
    const game = lobbyGame(db);
    if (!game) {
      return reply.code(noOpenGame.status).send(noOpenGame.body);
    }
    const info = db
      .prepare('UPDATE participant SET ready = 1 WHERE game_id = ? AND player_uuid = ?')
      .run(game.id, playerUuid);
    if (info.changes === 0) {
      return reply.code(404).send({
        error: { code: 'NOT_FOUND', message: 'Rejoins la partie avant de te déclarer prêt.' },
      });
    }
    broadcastRoster(game.id);
    return { ...participantView(db, game.id, playerUuid), ready: true };
  });

  // E02-REQ-05 / E02-REQ-10 — the nothing-retyped restore (S3 rides this).
  app.get('/api/players/me', async (req, reply) => {
    const query = (req.query ?? {}) as { player_uuid?: string };
    const playerUuid = query.player_uuid ?? '';
    if (!PLAYER_UUID_RE.test(playerUuid)) {
      return reply.code(400).send({
        error: { code: 'INVALID_UUID', message: 'Identifiant de joueur invalide.' },
      });
    }
    const game = lobbyGame(db);
    if (!game) {
      return reply.code(noOpenGame.status).send(noOpenGame.body);
    }
    const view = participantView(db, game.id, playerUuid);
    if (!view) {
      return reply.code(404).send({
        error: { code: 'NOT_FOUND', message: 'Tu n’as pas encore rejoint la partie.' },
      });
    }
    return { ...view, game_status: game.status };
  });

  // E02-REQ-07 / INV-1 — the lobby preload payload. The correct answer never
  // rides along: is_correct reaches clients only in E03's reveal event.
  app.get('/api/game/quiz', async (_req, reply) => {
    const game = lobbyGame(db);
    if (!game) {
      return reply.code(noOpenGame.status).send(noOpenGame.body);
    }
    const quiz = db.prepare('SELECT name FROM quiz WHERE id = ?').get(game.quiz_id) as
      | { name: string }
      | undefined;
    if (!quiz) {
      return reply.code(404).send({
        error: { code: 'NOT_FOUND', message: 'Quiz introuvable.' },
      });
    }
    const questions = db
      .prepare(
        'SELECT id, position, text, photo IS NOT NULL AS has_photo FROM question WHERE quiz_id = ? ORDER BY position',
      )
      .all(game.quiz_id) as { id: number; position: number; text: string; has_photo: number }[];
    const choices = db
      .prepare(
        'SELECT c.id, c.question_id, c.position, c.text FROM choice c JOIN question q ON q.id = c.question_id WHERE q.quiz_id = ? ORDER BY c.position',
      )
      .all(game.quiz_id) as { id: number; question_id: number; position: number; text: string }[];
    return {
      name: quiz.name,
      questions: questions.map((q) => ({
        id: q.id,
        position: q.position,
        text: q.text,
        photo_url: q.has_photo === 1 ? `/media/photos/${q.id}` : null,
        choices: choices
          .filter((c) => c.question_id === q.id)
          .map((c) => ({ id: c.id, position: c.position, text: c.text })),
      })),
    };
  });

  /** The roster-ready view of one participant, or undefined when absent. */
  function participantView(
    db_: Database,
    gameId: number,
    playerUuid: string,
  ): { game_id: number; name: string; avatar_id: number; ready: boolean } | undefined {
    const row = db_
      .prepare(
        'SELECT name, avatar_id, ready FROM participant WHERE game_id = ? AND player_uuid = ?',
      )
      .get(gameId, playerUuid) as
      | { name: string; avatar_id: number; ready: number }
      | undefined;
    if (!row) return undefined;
    return {
      game_id: gameId,
      name: row.name,
      avatar_id: row.avatar_id,
      ready: row.ready === 1,
    };
  }
}
