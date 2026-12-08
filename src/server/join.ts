import type { FastifyInstance } from 'fastify';
import type { Database } from 'better-sqlite3';
import { AVATAR_COUNT, PLAYER_UUID_RE, type PreloadQuiz } from '../shared/types.ts';
import { sessionValid } from './admin.ts';
import { logInfo } from './logger.ts';
import { gameSnapshot, latestGame, podiumPayload, questionPosition, revealPayload, type StreamHub } from './stream.ts';
// E02 contract rules: name is required, 1..20 characters, no moderation.
const NAME_MAX = 20;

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

/** The game a phone may still join (2026-12-08): waiting for players OR
    already running — a latecomer plays the live questions, past ones stand as
    misses (no answer row, 0 pts, the recap derives them). */
function joinableGame(db: Database): { id: number; quiz_id: number; status: string } | undefined {
  return db
    .prepare(
      "SELECT id, quiz_id, status FROM game WHERE status IN ('lobby', 'running') ORDER BY id DESC LIMIT 1",
    )
    .get() as { id: number; quiz_id: number; status: string } | undefined;
}

/**
 * The lobby preload payload (E02-REQ-07), shared with the host view (E03):
 * quiz name + every question with its 4 choices. The correct answer never
 * rides along: is_correct reaches clients only in E03's reveal event.
 */
export function preloadQuiz(db: Database, quizId: number): PreloadQuiz | undefined {
  const quiz = db.prepare('SELECT name FROM quiz WHERE id = ?').get(quizId) as
    | { name: string }
    | undefined;
  if (!quiz) return undefined;
  const questions = db
    .prepare(
      'SELECT id, position, text, photo IS NOT NULL AS has_photo FROM question WHERE quiz_id = ? ORDER BY position',
    )
    .all(quizId) as { id: number; position: number; text: string; has_photo: number }[];
  const choices = db
    .prepare(
      'SELECT c.id, c.question_id, c.position, c.text FROM choice c JOIN question q ON q.id = c.question_id WHERE q.quiz_id = ? ORDER BY c.position',
    )
    .all(quizId) as { id: number; question_id: number; position: number; text: string }[];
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
}

/**
 * Join module (E02): participant identity, join/ready/restore API, the quiz
 * preload payload and the one SSE transport (AD-3). Unauthenticated by design —
 * players are their localStorage UUID (INV-5); the admin guard never sees
 * these routes (plugin scope, like media). One exception on the transport:
 * the host stream (`role=host`) requires the admin session (2026-12-08).
 * The stream hub is shared with E03's live module so game events ride the
 * same connection.
 */
export async function joinRoutes(
  app: FastifyInstance,
  opts: { db: Database; hub: StreamHub },
): Promise<void> {
  const { db, hub } = opts;

  // AD-3 / E02-REQ-14 — the stream itself must be unbuffered-friendly: proper
  // content-type, no content-length, flushed headers. The vhost sets
  // `proxy_buffering off;`; `x-accel-buffering: no` keeps any other
  // intermediary from buffering it anyway.
  app.get('/api/stream', async (req, reply) => {
    const query = (req.query ?? {}) as { player?: string; role?: string };
    const isHost = query.role === 'host';
    const playerUuid =
      typeof query.player === 'string' && PLAYER_UUID_RE.test(query.player) ? query.player : null;
    if (!isHost && playerUuid === null) {
      return reply.code(400).send({
        error: { code: 'INVALID_STREAM_CLIENT', message: 'Flux indisponible.' },
      });
    }
    // The host channel is the admin's (2026-12-08, Hugo): a phone cannot ride
    // the aggregate stream — players connect with their uuid instead.
    if (isHost && !sessionValid(db, req.cookies.sid)) {
      return reply.code(401).send({
        error: { code: 'UNAUTHORIZED', message: 'Connecte-toi pour accéder à cet espace.' },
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
    hub.clients.add(raw);
    logInfo('sse connect', {
      clients: hub.clients.size,
      role: isHost ? 'host' : 'player',
      player: playerUuid?.slice(0, 8),
    });
    // E03 — the tag lets the hub address this phone personally (reveal `result`,
    // podium `you`); host and untagged watchers get the aggregate payloads.
    if (playerUuid !== null) hub.tagPlayer(raw, playerUuid);
    raw.write('retry: 1000\n\n');
    // E03 contract — a `game` snapshot is always sent first on (re)connect:
    // the source of truth every client reconciles from (AD-4 restart, drops).
    const game = latestGame(db);
    if (game) {
      hub.send(raw, hub.event('game', gameSnapshot(db, game)));
      // E03-REQ-24 — a (re)connect during the reveal replays it, so a blip that
      // swallowed the event still lands the client on the current truth. Phones
      // keep the reveal up through the standings (their view between questions);
      // the host is already past it by then and reads the standings off the
      // snapshot instead. One payload builder with the live broadcast.
      if (game.phase === 'reveal' || (game.phase === 'standings' && !isHost)) {
        const replay = revealPayload(db, game, playerUuid ?? undefined);
        if (replay) {
          hub.send(raw, hub.event('reveal', replay));
          logInfo('sse replay reveal', { index: replay.index, role: isHost ? 'host' : 'player' });
        }
      }
      // 2026-12-08 resilience — a (re)connect during an open question replays
      // the window: the snapshot carries the phase but no deadline, so a phone
      // that reloaded mid-question (or lands on a restart's re-armed window)
      // gets its countdown back. The host re-arms from the GET view instead.
      if (game.phase === 'question' && !isHost && game.current_question_id !== null) {
        const row = db
          .prepare('SELECT question_opened_at, question_reveal_at FROM game WHERE id = ?')
          .get(game.id) as { question_opened_at: string | null; question_reveal_at: string | null };
        if (row.question_opened_at && row.question_reveal_at) {
          hub.send(
            raw,
            hub.event('question_open', {
              index: questionPosition(db, game.current_question_id),
              opened_at: row.question_opened_at,
              reveal_at: row.question_reveal_at,
            }),
          );
        }
      }
      // E04-REQ-05 — a (re)connect during the podium replays the push the same
      // way: the snapshot carries the phase but not the phone's rank, so the
      // end screen (rank + recap CTA) resyncs from this event. Participants
      // only — a stranger stays on the French no-game screen, and the host
      // connection keeps its aggregate-only view.
      if (game.phase === 'podium' && !isHost && playerUuid !== null) {
        const replay = podiumPayload(db, game, playerUuid);
        if (replay) hub.send(raw, hub.event('podium', replay));
      }
    }
    // New connections get the current roster at once: EventSource cannot
    // replay a broadcast that fired before it connected.
    const lobby = lobbyGame(db);
    if (lobby) hub.send(raw, hub.rosterChunk(lobby.id));
    req.raw.on('close', () => {
      hub.clients.delete(raw);
      hub.untagPlayer(raw);
      logInfo('sse close', {
        clients: hub.clients.size,
        role: isHost ? 'host' : 'player',
        player: playerUuid?.slice(0, 8),
      });
    });
  });

  // The phone's side of the story: the SPA beacons network failures and
  // unhandled errors here (best-effort) — a client « Impossible de joindre
  // le serveur » would otherwise leave no trace server-side. Public, size
  // capped so it cannot be flooded.
  app.post('/api/client-logs', async (req, reply) => {
    const body = (req.body ?? {}) as { lines?: unknown };
    if (!Array.isArray(body.lines)) {
      return reply.code(400).send({
        error: { code: 'INVALID_LOGS', message: 'Rien à journaliser.' },
      });
    }
    for (const line of body.lines.slice(0, 20)) {
      if (typeof line === 'string' && line.length > 0) {
        logInfo('client', line.slice(0, 400));
      }
    }
    return { ok: true };
  });

  // E02-REQ-03 — one call seats the player: upsert on (game_id, player_uuid),
  // a rejoin never duplicates (contract identity.row). Since 2026-12-08 a
  // running game takes latecomers too (the snapshot + window replay seat them
  // on the live question; ready only matters in the lobby).
  app.post('/api/join', async (req, reply) => {
    const game = joinableGame(db);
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
    // E02-REQ-09 — the push happens the moment the row changes: well under one second.
    hub.broadcastRoster(game.id);
    logInfo('player seated', { name: name, avatar_id: avatarId });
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
    hub.broadcastRoster(game.id);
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
    // A refresh mid-game must seat the phone back into the live view
    // (E03-REQ-24); a refresh after the podium still needs the seat — the
    // end screen shows the player's name and avatar (E04-REQ-05). Either
    // way the client routes on the returned game_status.
    const game = latestGame(db);
    if (!game) {
      return reply.code(noOpenGame.status).send(noOpenGame.body);
    }
    const view = participantView(db, game.id, playerUuid);
    if (!view) {
      return reply.code(404).send({
        error: { code: 'NOT_FOUND', message: 'Tu n’as pas encore rejoint la partie.' },
      });
    }
    logInfo('player restored', { name: view.name, game_status: game.status });
    return { ...view, game_status: game.status };
  });

  // E02-REQ-07 / INV-1 — the lobby preload payload. Also serves a running
  // game: a phone restoring mid-game (see /api/players/me) preloads the same
  // quiz — choices only, the correct answer never rides along.
  app.get('/api/game/quiz', async (_req, reply) => {
    const game = latestGame(db);
    if (!game || game.status === 'ended') {
      return reply.code(noOpenGame.status).send(noOpenGame.body);
    }
    const quiz = preloadQuiz(db, game.quiz_id);
    if (!quiz) {
      return reply.code(404).send({
        error: { code: 'NOT_FOUND', message: 'Quiz introuvable.' },
      });
    }
    return quiz;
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
