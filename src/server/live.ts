import type { FastifyInstance } from 'fastify';
import type { Database } from 'better-sqlite3';
import {
  PLAYER_UUID_RE,
  QUESTION_DURATION_MS,
  type AnswerPayload,
  type HostGameCreated,
  type HostGameView,
  type HostQuizOption,
} from '../shared/types.ts';
import { sessionValid } from './admin.ts';
import { preloadQuiz } from './join.ts';
import { logInfo } from './logger.ts';
import {
  correctChoiceId,
  gameSnapshot,
  latestGame,
  questionPosition,
  revealPayload,
  scoreRows,
  type StreamHub,
} from './stream.ts';

const isoNow = () => new Date().toISOString();

interface GameRow {
  id: number;
  quiz_id: number;
  status: string;
  phase: string;
  current_question_id: number | null;
  question_opened_at: string | null;
  question_reveal_at: string | null;
}

const fullGameRow = (db: Database, id: number): GameRow | undefined =>
  db
    .prepare(
      `SELECT id, quiz_id, status, phase, current_question_id,
              question_opened_at, question_reveal_at
       FROM game WHERE id = ?`,
    )
    .get(id) as GameRow | undefined;

/**
 * The reveal step — one path, four triggers (host advance, all-answered,
 * server timer, restart restore). Phase persists first (AD-4), then the event
 * rides the stream: the host and untagged watchers get the aggregate, each
 * answering player their `result`.
 */
const revealQuestion = (db: Database, hub: StreamHub, game: GameRow): boolean => {
  const payload = revealPayload(db, game, undefined);
  if (!payload) return false; // INV-3 violation upstream — the host fallback stays in charge
  // The conditional update is the idempotence lock (2026-12-08): the triggers
  // may reach the reveal together — exactly one broadcasts, the others no-op.
  const done = db
    .prepare("UPDATE game SET phase = 'reveal' WHERE id = ? AND phase = 'question'")
    .run(game.id);
  if (done.changes === 0) return true; // another trigger already revealed
  logInfo('reveal', { game_id: game.id, question_id: game.current_question_id });
  hub.broadcastEach((playerUuid) => {
    const per = revealPayload(db, game, playerUuid);
    return per === null ? '' : hub.event('reveal', per);
  });
  return true;
};

// The pending server-side reveal — one game at a time (INV-4), one timer.
// unref(): the listening socket keeps the loop alive; an armed reveal must
// never hold app.close() (the unit tests) hostage.
let revealTimer: NodeJS.Timeout | undefined;

// Lets the host screen's client-side auto-advance win the race at 0 s — the
// server reveal is the fallback no dead client can take away.
const REVEAL_GRACE_MS = 500;

const cancelReveal = (): void => {
  if (revealTimer) {
    clearTimeout(revealTimer);
    revealTimer = undefined;
  }
};

/** Arms the server reveal at the persisted deadline — the anti-soft-lock net. */
const scheduleReveal = (db: Database, hub: StreamHub, game: GameRow): void => {
  cancelReveal();
  const delay =
    Math.max(0, Date.parse(game.question_reveal_at ?? '') - Date.now()) + REVEAL_GRACE_MS;
  revealTimer = setTimeout(() => {
    revealTimer = undefined;
    const fresh = fullGameRow(db, game.id);
    if (!fresh || fresh.status !== 'running' || fresh.phase !== 'question') return;
    if (revealQuestion(db, hub, fresh)) {
      logInfo('window elapsed — server revealed', {
        game_id: fresh.id,
        question_id: fresh.current_question_id,
      });
    }
  }, delay);
  revealTimer.unref();
};

/**
 * Called once at process start (2026-12-08 resilience, supersedes REQ-23's
 * past-due reveal): a question still open resumes from 0 — the window is
 * re-armed in full and the server timer takes the reveal back from the (dead
 * or alive) host screen. Everyone having answered is the one exception: the
 * question is dead, reveal at once instead of projecting 15 s of nothing.
 * Nobody is connected at startup; clients pick the fresh window up through
 * the connect snapshot + question_open replay.
 */
export function restoreLiveGame(db: Database, hub: StreamHub): void {
  const latest = latestGame(db);
  const game = latest ? fullGameRow(db, latest.id) : undefined;
  if (!game || game.status !== 'running' || game.phase !== 'question' || game.current_question_id === null) {
    return;
  }
  const joined = (
    db.prepare('SELECT COUNT(*) AS n FROM participant WHERE game_id = ?').get(game.id) as {
      n: number;
    }
  ).n;
  const answered = (
    db
      .prepare('SELECT COUNT(*) AS n FROM answer WHERE game_id = ? AND question_id = ?')
      .get(game.id, game.current_question_id) as { n: number }
  ).n;
  if (joined > 0 && answered >= joined) {
    revealQuestion(db, hub, game);
    logInfo('boot restored all-answered reveal', { game_id: game.id, question_id: game.current_question_id });
    return;
  }
  const openedAt = isoNow();
  const revealAt = new Date(Date.now() + QUESTION_DURATION_MS).toISOString();
  db.prepare('UPDATE game SET question_opened_at = ?, question_reveal_at = ? WHERE id = ?').run(
    openedAt,
    revealAt,
    game.id,
  );
  scheduleReveal(db, hub, { ...game, question_reveal_at: revealAt });
  logInfo('boot re-armed question window', {
    game_id: game.id,
    question_id: game.current_question_id,
    reveal_at: revealAt,
  });
}

/**
 * Live game module (E03): the host endpoints and the game state machine, on
 * the SSE vocabulary of epic-live-game-loop/contract.yaml. Since 2026-12-08
 * (Hugo) the admin session is the only host credential — every /api/host call
 * requires it (supersedes the per-game host token, E03-REQ-19), and the admin
 * may stop a running game (E03-REQ-24).
 */
export async function liveRoutes(
  app: FastifyInstance,
  opts: { db: Database; hub: StreamHub },
): Promise<void> {
  const { db, hub } = opts;

  app.addHook('preHandler', async (req, reply) => {
    // Plugin-scope hook, but the gate covers the host surface only — the
    // player answer route (INV-2/INV-5) shares this module and stays open.
    if (!req.url.startsWith('/api/host')) return;
    if (!sessionValid(db, req.cookies.sid)) {
      await reply.code(401).send({
        error: { code: 'UNAUTHORIZED', message: 'Connecte-toi pour accéder à cet espace.' },
      });
    }
  });

  /** The latest game, fully loaded — the session gate above is the authorization. */
  const currentGame = (): GameRow | undefined => {
    const latest = latestGame(db);
    return latest ? fullGameRow(db, latest.id) : undefined;
  };

  /** One machine step: open a question — persist first (AD-4), then broadcast. */
  const openQuestion = (game: GameRow, questionId: number): void => {
    const openedAt = isoNow();
    const revealAt = new Date(Date.now() + QUESTION_DURATION_MS).toISOString();
    db.prepare(
      `UPDATE game SET status = 'running', phase = 'question', current_question_id = ?,
              question_opened_at = ?, question_reveal_at = ? WHERE id = ?`,
    ).run(questionId, openedAt, revealAt, game.id);
    logInfo('question open', { game_id: game.id, question_id: questionId, reveal_at: revealAt });
    // The server clock takes the reveal back from the host screen: its
    // auto-advance stays the visible path, the timer is the net.
    scheduleReveal(db, hub, { ...game, question_reveal_at: revealAt });
    hub.broadcast(
      hub.event('question_open', {
        index: questionPosition(db, questionId),
        opened_at: openedAt,
        reveal_at: revealAt,
      }),
    );
  };

  /** E03-REQ-20 — podium: the game ends, a new one may now be created (INV-4). */
  const endGame = (game: GameRow): void => {
    cancelReveal(); // no armed reveal may fire on an ended game
    db.prepare(
      `UPDATE game SET status = 'ended', phase = 'podium', current_question_id = NULL,
              question_opened_at = NULL, question_reveal_at = NULL WHERE id = ?`,
    ).run(game.id);
    // One ordered query (same ranking as scoreRows) feeds the top3 and each
    // phone's own rank — the host connection gets the aggregate only.
    const ranking = db
      .prepare(
        `SELECT p.player_uuid, p.name, p.avatar_id,
                COALESCE((SELECT SUM(a.points) FROM answer a WHERE a.participant_id = p.id), 0) AS score
         FROM participant p WHERE p.game_id = ?
         ORDER BY score DESC, p.joined_at, p.id`,
      )
      .all(game.id) as { player_uuid: string; name: string; avatar_id: number; score: number }[];
    const top3 = ranking.slice(0, 3).map(({ name, avatar_id, score }) => ({ name, avatar_id, score }));
    logInfo('podium — game ended', { game_id: game.id, players: ranking.length });
    hub.broadcastEach((playerUuid) => {
      const rank = playerUuid
        ? ranking.findIndex((row) => row.player_uuid === playerUuid) + 1
        : 0;
      return hub.event('podium', rank > 0 ? { top3, you: { rank } } : { top3 });
    });
  };

  // The setup picker — public read, the session-gated /admin list stays admin-only.
  app.get('/api/host/quizzes', async () => {
    return db
      .prepare(
        `SELECT q.id, q.name,
                (SELECT COUNT(*) FROM question qq WHERE qq.quiz_id = q.id) AS question_count
         FROM quiz q ORDER BY q.created_at DESC, q.id DESC`,
      )
      .all() as HostQuizOption[];
  });

  // E03-REQ-02 / INV-4 — create the single game; the admin session is the host.
  app.post('/api/host/game', async (req, reply) => {
    const body = (req.body ?? {}) as { quiz_id?: unknown };
    if (typeof body.quiz_id !== 'number' || !Number.isInteger(body.quiz_id)) {
      return reply.code(400).send({
        error: { code: 'INVALID_QUIZ', message: 'Choisis un quiz.' },
      });
    }
    const quiz = db.prepare('SELECT id, name FROM quiz WHERE id = ?').get(body.quiz_id) as
      | { id: number; name: string }
      | undefined;
    if (!quiz) {
      return reply.code(404).send({
        error: { code: 'QUIZ_NOT_FOUND', message: 'Quiz introuvable.' },
      });
    }
    const count = db.prepare('SELECT COUNT(*) AS n FROM question WHERE quiz_id = ?').get(quiz.id) as {
      n: number;
    };
    if (count.n === 0) {
      // E03-REQ-22 — an empty quiz cannot host the evening.
      return reply.code(400).send({
        error: { code: 'EMPTY_QUIZ', message: 'Ce quiz ne contient aucune question. Ajoute-en au moins une !' },
      });
    }
    const existing = latestGame(db);
    if (existing && existing.status !== 'ended') {
      return reply.code(409).send({
        error: {
          code: 'GAME_ALREADY_OPEN',
          message: 'Une partie est déjà en cours — arrête-la depuis l’écran host pour en lancer une autre.',
        },
      });
    }
    const result = db
      .prepare("INSERT INTO game (quiz_id, status, phase, created_at) VALUES (?, 'lobby', 'lobby', ?)")
      .run(quiz.id, isoNow());
    const created = fullGameRow(db, Number(result.lastInsertRowid));
    logInfo('game created', { game_id: Number(result.lastInsertRowid), quiz_id: quiz.id });
    if (created) hub.broadcast(hub.event('game', gameSnapshot(db, created)));
    return reply.code(201).send({ game_id: Number(result.lastInsertRowid) } satisfies HostGameCreated);
  });

  // E03-REQ-24 (Hugo, 2026-12-08) — the admin cuts the evening short: the game
  // ends where it stands (podium semantics — phones land on rank + recap) and
  // a new one may open at once (INV-4).
  app.post('/api/host/game/stop', async (_req, reply) => {
    const game = currentGame();
    if (!game || game.status === 'ended') {
      return reply.code(409).send({
        error: { code: 'INVALID_STATE', message: 'Aucune partie à arrêter.' },
      });
    }
    logInfo('game stopped by admin', { game_id: game.id, phase: game.phase });
    endGame(game);
    // The snapshot re-arms the host screen on the podium with fresh scores.
    const ended = fullGameRow(db, game.id);
    if (ended) hub.broadcast(hub.event('game', gameSnapshot(db, ended)));
    return { ok: true };
  });

  // The admin pages' banner probe — the one-byte answer to « is the evening
  // running? ». null once the game ended (the banner disappears with it).
  app.get('/api/host/game/status', async () => {
    const game = latestGame(db);
    return { status: game && game.status !== 'ended' ? game.status : null };
  });

  // Everything the projected screen renders — the correct choice rides only
  // once revealed (INV-3).
  app.get('/api/host/game', async (_req, reply) => {
    const game = latestGame(db);
    if (!game) {
      return reply.code(404).send({
        error: { code: 'NO_GAME', message: 'Aucune partie pour l’instant.' },
      });
    }
    const full = fullGameRow(db, game.id);
    if (!full) {
      return reply.code(404).send({
        error: { code: 'NO_GAME', message: 'Aucune partie pour l’instant.' },
      });
    }
    const quiz = preloadQuiz(db, full.quiz_id);
    if (!quiz) {
      return reply.code(404).send({
        error: { code: 'NOT_FOUND', message: 'Quiz introuvable.' },
      });
    }
    const players = (
      db
        .prepare(
          'SELECT name, avatar_id, ready FROM participant WHERE game_id = ? ORDER BY joined_at, id',
        )
        .all(full.id) as { name: string; avatar_id: number; ready: number }[]
    ).map((p) => ({ name: p.name, avatar_id: p.avatar_id, ready: p.ready === 1 }));
    const view: HostGameView = {
      ...gameSnapshot(db, full),
      players,
      quiz,
      reveal_at: full.question_reveal_at,
    };
    if (full.phase === 'reveal' && full.current_question_id !== null) {
      const correct = correctChoiceId(db, full.current_question_id);
      if (correct !== undefined) view.correct_choice_id = correct;
    }
    return view;
  });

  // E03-REQ-03 — lobby → question 1. The host may start past stragglers; the
  // warning is the host screen's business, never a server block.
  app.post('/api/host/game/start', async (_req, reply) => {
    const game = currentGame();
    if (!game) {
      return reply.code(404).send({
        error: { code: 'NO_GAME', message: 'Aucune partie pour l’instant.' },
      });
    }
    if (game.status !== 'lobby') {
      return reply.code(409).send({
        error: { code: 'INVALID_STATE', message: 'La partie a déjà commencé.' },
      });
    }
    const first = db
      .prepare('SELECT id FROM question WHERE quiz_id = ? ORDER BY position LIMIT 1')
      .get(game.quiz_id) as { id: number } | undefined;
    if (!first) {
      // Unreachable while creation refuses empty quizzes — kept as a guard.
      return reply.code(409).send({
        error: { code: 'EMPTY_QUIZ', message: 'Ce quiz ne contient aucune question.' },
      });
    }
    openQuestion(game, first.id);
    return { ok: true };
  });

  // E03-REQ-11/14/15/20 — one keypress, one step through the machine.
  app.post('/api/host/game/advance', async (_req, reply) => {
    const game = currentGame();
    if (!game) {
      return reply.code(404).send({
        error: { code: 'NO_GAME', message: 'Aucune partie pour l’instant.' },
      });
    }
    if (game.status !== 'running' || game.current_question_id === null) {
      return reply.code(409).send({
        error: { code: 'INVALID_STATE', message: 'La partie n’est pas en cours.' },
      });
    }

    if (game.phase === 'question') {
      // Reveal: the single correct choice, and nothing else about the quiz (INV-3).
      if (!revealQuestion(db, hub, game)) {
        return reply.code(500).send({
          error: { code: 'INTERNAL_ERROR', message: 'Erreur inattendue.' },
        });
      }
      return { ok: true };
    }

    if (game.phase === 'reveal') {
      db.prepare("UPDATE game SET phase = 'standings' WHERE id = ?").run(game.id);
      logInfo('standings', { game_id: game.id });
      hub.broadcast(hub.event('standings', { ranking: scoreRows(db, game.id) }));
      return { ok: true };
    }

    if (game.phase === 'standings') {
      const next = db
        .prepare(
          'SELECT id FROM question WHERE quiz_id = ? AND position > ? ORDER BY position LIMIT 1',
        )
        .get(game.quiz_id, questionPosition(db, game.current_question_id)) as
        | { id: number }
        | undefined;
      if (next) {
        openQuestion(game, next.id);
        return { ok: true };
      }
      endGame(game);
      return { ok: true };
    }

    return reply.code(409).send({
      error: { code: 'INVALID_STATE', message: 'Rien à enchaîner depuis cet écran.' },
    });
  });

  // The player's one client-initiated call while a question is live (INV-2):
  // the server clock is the timing authority, the first answer stands, a late
  // one is refused with no row (the honest missed path), and every accepted
  // answer is persisted before any reveal can fire (AD-4).
  app.post('/api/answers', async (req, reply) => {
    const body = (req.body ?? {}) as AnswerPayload;
    const playerUuid = typeof body.player_uuid === 'string' ? body.player_uuid : '';
    if (!PLAYER_UUID_RE.test(playerUuid)) {
      return reply.code(400).send({
        error: { code: 'INVALID_UUID', message: 'Identifiant de joueur invalide.' },
      });
    }
    const questionId = body.question_id;
    const choiceId = body.choice_id;
    if (
      typeof questionId !== 'number' ||
      !Number.isInteger(questionId) ||
      typeof choiceId !== 'number' ||
      !Number.isInteger(choiceId)
    ) {
      return reply.code(400).send({
        error: { code: 'INVALID_ANSWER', message: 'Réponse invalide.' },
      });
    }
    const game = currentGame();
    if (!game || game.status !== 'running' || game.phase !== 'question' || game.current_question_id === null) {
      return reply.code(409).send({
        error: { code: 'INVALID_STATE', message: 'Aucune question n’est ouverte pour l’instant.' },
      });
    }
    if (game.current_question_id !== questionId) {
      return reply.code(409).send({
        error: { code: 'INVALID_STATE', message: 'Cette question n’est pas celle qui est ouverte.' },
      });
    }
    // The window end (persisted, server clock) closes the question — the host
    // screen's auto-advance is only the reveal's trigger, never the deadline.
    const revealMs = game.question_reveal_at ? Date.parse(game.question_reveal_at) : 0;
    if (Date.now() >= revealMs) {
      return reply.code(409).send({
        error: { code: 'QUESTION_CLOSED', message: 'Trop tard ! La question est terminée.' },
      });
    }
    const participant = db
      .prepare('SELECT id FROM participant WHERE game_id = ? AND player_uuid = ?')
      .get(game.id, playerUuid) as { id: number } | undefined;
    if (!participant) {
      return reply.code(404).send({
        error: { code: 'NOT_FOUND', message: 'Rejoins la partie avant de répondre !' },
      });
    }
    // INV-3 — one query validates belonging AND reads E01's correct mark.
    const choice = db
      .prepare('SELECT id, is_correct FROM choice WHERE id = ? AND question_id = ?')
      .get(choiceId, questionId) as { id: number; is_correct: number } | undefined;
    if (!choice) {
      return reply.code(400).send({
        error: { code: 'INVALID_CHOICE', message: 'Ce choix ne fait pas partie de la question.' },
      });
    }
    const prior = db
      .prepare('SELECT id FROM answer WHERE game_id = ? AND question_id = ? AND participant_id = ?')
      .get(game.id, questionId, participant.id);
    if (prior) {
      return reply.code(409).send({
        error: { code: 'ALREADY_ANSWERED', message: 'Tu as déjà répondu à cette question !' },
      });
    }
    const remainingMs = revealMs - Date.now();
    const points =
      choice.is_correct === 1 ? 500 + Math.round((500 * remainingMs) / QUESTION_DURATION_MS) : 0;
    const position =
      (
        db
          .prepare('SELECT COUNT(*) AS n FROM answer WHERE game_id = ? AND question_id = ?')
          .get(game.id, questionId) as { n: number }
      ).n + 1;
    db.prepare(
      `INSERT INTO answer (game_id, question_id, participant_id, choice_id, answered_at, remaining_ms, points, position)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(game.id, questionId, participant.id, choice.id, isoNow(), remainingMs, points, position);
    logInfo('answer recorded', {
      game_id: game.id,
      question_id: questionId,
      position,
      choice_id: choiceId,
      correct: choice.is_correct === 1,
      points,
    });
    // E03-REQ-13 — the tick rides the open stream (INV-2: no polling). The
    // 1-based arrival order IS the answered count for this question.
    hub.broadcast(hub.event('answer_count', { answered: position }));
    // E03-REQ-11's rule — every joined player has answered: reveal at once,
    // no dead wait for the clock. The window end stays the host's fallback.
    const joined = (
      db.prepare('SELECT COUNT(*) AS n FROM participant WHERE game_id = ?').get(game.id) as {
        n: number;
      }
    ).n;
    if (position >= joined) revealQuestion(db, hub, game);
    return { ok: true };
  });
}
