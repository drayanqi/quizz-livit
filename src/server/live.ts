import { randomUUID } from 'node:crypto';
import type { FastifyInstance, FastifyReply } from 'fastify';
import type { Database } from 'better-sqlite3';
import {
  QUESTION_DURATION_MS,
  type HostGameCreated,
  type HostGameView,
  type HostQuizOption,
} from '../shared/types.ts';
import { preloadQuiz } from './join.ts';
import { gameSnapshot, latestGame, scoreRows, type StreamHub } from './stream.ts';

const isoNow = () => new Date().toISOString();

interface GameRow {
  id: number;
  quiz_id: number;
  status: string;
  host_token: string | null;
  phase: string;
  current_question_id: number | null;
  question_opened_at: string | null;
  question_reveal_at: string | null;
}

const fullGameRow = (db: Database, id: number): GameRow | undefined =>
  db
    .prepare(
      `SELECT id, quiz_id, status, host_token, phase, current_question_id,
              question_opened_at, question_reveal_at
       FROM game WHERE id = ?`,
    )
    .get(id) as GameRow | undefined;

/** 1-based position of a question, for the event payloads' `index`. */
const questionPosition = (db: Database, questionId: number): number | undefined =>
  (db.prepare('SELECT position FROM question WHERE id = ?').get(questionId) as
    | { position: number }
    | undefined)?.position;

/** The single correct choice of a question (INV-3 — E01 stores exactly one). */
const correctChoiceId = (db: Database, questionId: number): number | undefined =>
  (db.prepare('SELECT id FROM choice WHERE question_id = ? AND is_correct = 1').get(questionId) as
    | { id: number }
    | undefined)?.id;

/**
 * Live game module (E03): the host endpoints and the game state machine, on
 * the SSE vocabulary of epic-live-game-loop/contract.yaml. The host screen is
 * open (no password gate — settled decision); every MUTATING call carries the
 * per-game host token issued once at creation (E03-REQ-19), so a player who
 * opens /host can watch but not act.
 */
export async function liveRoutes(
  app: FastifyInstance,
  opts: { db: Database; hub: StreamHub },
): Promise<void> {
  const { db, hub } = opts;

  const refuseNotHost = (reply: FastifyReply) =>
    reply.code(403).send({
      error: { code: 'HOST_FORBIDDEN', message: 'Commande réservée au host de la partie.' },
    });

  /** The latest game, only when the token matches its host — otherwise undefined. */
  const hostGame = (token: unknown): GameRow | undefined => {
    if (typeof token !== 'string' || token.length === 0) return undefined;
    const game = db
      .prepare(
        `SELECT id, quiz_id, status, host_token, phase, current_question_id,
                question_opened_at, question_reveal_at
         FROM game ORDER BY id DESC LIMIT 1`,
      )
      .get() as GameRow | undefined;
    return game && game.host_token === token ? game : undefined;
  };

  /** One machine step: open a question — persist first (AD-4), then broadcast. */
  const openQuestion = (game: GameRow, questionId: number): void => {
    const openedAt = isoNow();
    const revealAt = new Date(Date.now() + QUESTION_DURATION_MS).toISOString();
    db.prepare(
      `UPDATE game SET status = 'running', phase = 'question', current_question_id = ?,
              question_opened_at = ?, question_reveal_at = ? WHERE id = ?`,
    ).run(questionId, openedAt, revealAt, game.id);
    hub.broadcast(
      hub.event('question_open', {
        index: questionPosition(db, questionId),
        opened_at: openedAt,
        reveal_at: revealAt,
      }),
    );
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

  // E03-REQ-02 / INV-4 — create the single game; the host token is returned only here.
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
        error: { code: 'GAME_ALREADY_OPEN', message: 'Une partie est déjà en cours. Une seule à la fois !' },
      });
    }
    const hostToken = randomUUID();
    const result = db
      .prepare("INSERT INTO game (quiz_id, status, host_token, phase, created_at) VALUES (?, 'lobby', ?, 'lobby', ?)")
      .run(quiz.id, hostToken, isoNow());
    const created = fullGameRow(db, Number(result.lastInsertRowid));
    if (created) hub.broadcast(hub.event('game', gameSnapshot(db, created)));
    return reply.code(201).send({
      game_id: Number(result.lastInsertRowid),
      host_token: hostToken,
    } satisfies HostGameCreated);
  });

  // Everything the projected screen renders — public read (watch-only host),
  // never the host_token. The correct choice rides only once revealed (INV-3).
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
  app.post('/api/host/game/start', async (req, reply) => {
    const body = (req.body ?? {}) as { host_token?: unknown };
    const game = hostGame(body.host_token);
    if (!game) return refuseNotHost(reply);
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
  app.post('/api/host/game/advance', async (req, reply) => {
    const body = (req.body ?? {}) as { host_token?: unknown };
    const game = hostGame(body.host_token);
    if (!game) return refuseNotHost(reply);
    if (game.status !== 'running' || game.current_question_id === null) {
      return reply.code(409).send({
        error: { code: 'INVALID_STATE', message: 'La partie n’est pas en cours.' },
      });
    }

    if (game.phase === 'question') {
      // Reveal: the single correct choice, and nothing else about the quiz (INV-3).
      const correct = correctChoiceId(db, game.current_question_id);
      if (correct === undefined) {
        return reply.code(500).send({
          error: { code: 'INTERNAL_ERROR', message: 'Erreur inattendue.' },
        });
      }
      db.prepare("UPDATE game SET phase = 'reveal' WHERE id = ?").run(game.id);
      hub.broadcast(
        hub.event('reveal', {
          index: questionPosition(db, game.current_question_id),
          correct_choice_id: correct,
        }),
      );
      return { ok: true };
    }

    if (game.phase === 'reveal') {
      db.prepare("UPDATE game SET phase = 'standings' WHERE id = ?").run(game.id);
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
      // E03-REQ-20 — podium: the game ends, a new one may now be created (INV-4).
      db.prepare(
        `UPDATE game SET status = 'ended', phase = 'podium', current_question_id = NULL,
                question_opened_at = NULL, question_reveal_at = NULL WHERE id = ?`,
      ).run(game.id);
      hub.broadcast(hub.event('podium', { top3: scoreRows(db, game.id).slice(0, 3) }));
      return { ok: true };
    }

    return reply.code(409).send({
      error: { code: 'INVALID_STATE', message: 'Rien à enchaîner depuis cet écran.' },
    });
  });
}
