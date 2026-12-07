import type { FastifyInstance } from 'fastify';
import type { Database } from 'better-sqlite3';
import { PLAYER_UUID_RE, type RecapPayload, type RecapQuestion } from '../shared/types.ts';

/**
 * Recap module (E04): the one read path — GET /api/recap keyed by the
 * localStorage uuid (INV-5: the uuid IS the credential, no auth). Derivation
 * only: everything comes from E03's recorded answers and E01's quiz data
 * model — no writes, no new tables. No game-status gate: mid-game the payload
 * honestly reflects answered-so-far.
 */
export async function recapRoutes(
  app: FastifyInstance,
  opts: { db: Database },
): Promise<void> {
  const { db } = opts;

  app.get('/api/recap', async (req, reply) => {
    const query = (req.query ?? {}) as { player_uuid?: string };
    const playerUuid = query.player_uuid ?? '';
    if (!PLAYER_UUID_RE.test(playerUuid)) {
      return reply.code(400).send({
        error: { code: 'INVALID_UUID', message: 'Identifiant de joueur invalide.' },
      });
    }
    // The player's game = their latest participant row (INV-4 keeps one game
    // at a time; a uuid from an earlier game still gets that game's recap).
    const seat = db
      .prepare(
        `SELECT p.id AS participant_id, g.id AS game_id, g.quiz_id, q.name AS quiz_name
         FROM participant p
         JOIN game g ON g.id = p.game_id
         JOIN quiz q ON q.id = g.quiz_id
         WHERE p.player_uuid = ?
         ORDER BY p.game_id DESC
         LIMIT 1`,
      )
      .get(playerUuid) as
      | { participant_id: number; game_id: number; quiz_id: number; quiz_name: string }
      | undefined;
    if (!seat) {
      return reply.code(404).send({
        error: { code: 'NOT_FOUND', message: 'Aucune partie pour ce joueur — rejoins la prochaine !' },
      });
    }
    // Same aggregate and ordering as the podium push (live.ts advance):
    // SUM of the participant's answer points, best first. Copied verbatim, not
    // extracted — this story must not touch the live loop; the test pins the
    // math so the two cannot drift silently.
    const ranking = db
      .prepare(
        `SELECT p.player_uuid, p.name, p.avatar_id,
                COALESCE((SELECT SUM(a.points) FROM answer a WHERE a.participant_id = p.id), 0) AS score
         FROM participant p WHERE p.game_id = ?
         ORDER BY score DESC, p.joined_at, p.id`,
      )
      .all(seat.game_id) as
      { player_uuid: string; name: string; avatar_id: number; score: number }[];
    const rank = ranking.findIndex((row) => row.player_uuid === playerUuid) + 1;
    // The « classement complet » (Hugo, 2026-12-07): everyone, best first —
    // the ranking is already computed, this is just its public shape.
    const standings = ranking.map((row, index) => ({
      rank: index + 1,
      name: row.name,
      avatar_id: row.avatar_id,
      score: row.score,
    }));
    // Every question of the quiz in position order, LEFT JOINed to the
    // player's answer: a miss is no row (E03 wrote none), i.e. answered false,
    // the null trio and 0 points — nothing is written at recap time.
    const rows = db
      .prepare(
        `SELECT q.id AS question_id, q.position, q.text, q.photo IS NOT NULL AS has_photo,
                a.choice_id, a.points, c.is_correct,
                CASE WHEN c.is_correct = 1 THEN 1 + (
                  SELECT COUNT(*) FROM answer a2
                  JOIN choice c2 ON c2.id = a2.choice_id
                  WHERE a2.game_id = ? AND a2.question_id = q.id AND a2.position < a.position AND c2.is_correct = 1
                ) ELSE NULL END AS correct_rank
         FROM question q
         LEFT JOIN answer a
           ON a.question_id = q.id AND a.game_id = ? AND a.participant_id = ?
         LEFT JOIN choice c ON c.id = a.choice_id
         WHERE q.quiz_id = ?
         ORDER BY q.position`,
      )
      .all(seat.game_id, seat.game_id, seat.participant_id, seat.quiz_id) as {
        question_id: number;
        position: number;
        text: string;
        has_photo: number;
        choice_id: number | null;
        points: number | null;
        correct_rank: number | null;
        is_correct: number | null;
      }[];
    const questions: RecapQuestion[] = rows.map((row) => ({
      question_id: row.question_id,
      position: row.position,
      text: row.text,
      photo_url: row.has_photo === 1 ? `/media/photos/${row.question_id}` : null,
      answered: row.choice_id !== null,
      choice_id: row.choice_id,
      correct: row.is_correct === null ? null : row.is_correct === 1,
      // Hugo, 2026-12-07: « 1er = premier à avoir trouvé » — rank among
      // correct answers only; a wrong or missed tap keeps no rank.
      position_rank: row.correct_rank,
      points: row.points ?? 0,
    }));
    const payload: RecapPayload = {
      quiz: { id: seat.quiz_id, name: seat.quiz_name },
      rank,
      score: ranking[rank - 1]?.score ?? 0,
      questions,
      standings,
    };
    return payload;
  });
}
