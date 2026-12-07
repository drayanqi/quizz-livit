import type { ServerResponse } from 'node:http';
import type { Database } from 'better-sqlite3';
import type {
  GamePhase,
  GameSnapshot,
  GameStatus,
  PersonalResult,
  PodiumEvent,
  RevealEvent,
  ScoreRow,
} from '../shared/types.ts';

// AD-3 — one SSE connection per client; a comment ping keeps idle proxies
// (nginx default proxy_read_timeout 60s) from eating a silent stream.
const PING_INTERVAL_MS = 25_000;

/**
 * The one SSE hub (AD-3): every connected client — players and the host —
 * shares one set of hijacked raw responses. E02 pushes roster events, E03
 * pushes game events on the same connection. `broadcast` sends one chunk to
 * everyone; `broadcastEach` personalizes per connection (E03 reveal `result`,
 * podium `you`), keyed by the player uuid the stream was opened with.
 */
export function createStreamHub(db: Database) {
  const clients = new Set<ServerResponse>();
  // raw response → player uuid (join.ts tags it after the uuid regex passes).
  const players = new Map<ServerResponse, string>();

  const send = (raw: ServerResponse, chunk: string): void => {
    try {
      raw.write(chunk);
    } catch {
      clients.delete(raw); // socket already gone; the close handler catches the rest
    }
  };

  const event = (name: string, payload: unknown): string =>
    `event: ${name}\ndata: ${JSON.stringify(payload)}\n\n`;

  const broadcast = (chunk: string): void => {
    if (clients.size === 0) return;
    for (const raw of clients) send(raw, chunk);
  };

  /** One event, one payload per connection: `undefined` uuid = host or untagged watcher. */
  const broadcastEach = (chunkFor: (playerUuid: string | undefined) => string): void => {
    if (clients.size === 0) return;
    for (const raw of clients) send(raw, chunkFor(players.get(raw)));
  };

  const tagPlayer = (raw: ServerResponse, playerUuid: string): void => {
    players.set(raw, playerUuid);
  };

  const untagPlayer = (raw: ServerResponse): void => {
    players.delete(raw);
  };

  const rosterChunk = (gameId: number): string => {
    const players = (
      db
        .prepare(
          'SELECT name, avatar_id, ready FROM participant WHERE game_id = ? ORDER BY joined_at, id',
        )
        .all(gameId) as { name: string; avatar_id: number; ready: number }[]
    ).map((p) => ({ name: p.name, avatar_id: p.avatar_id, ready: p.ready === 1 }));
    return event('roster', { players });
  };

  const broadcastRoster = (gameId: number): void => {
    if (clients.size === 0) return;
    broadcast(rosterChunk(gameId));
  };

  const close = (): void => {
    for (const raw of clients) {
      try {
        raw.end();
      } catch {
        // already gone
      }
    }
    clients.clear();
    players.clear();
  };

  const ping = setInterval(() => {
    for (const raw of clients) send(raw, ':ping\n\n');
  }, PING_INTERVAL_MS);
  ping.unref();

  return {
    clients,
    send,
    event,
    broadcast,
    broadcastEach,
    tagPlayer,
    untagPlayer,
    rosterChunk,
    broadcastRoster,
    close,
  };
}

export type StreamHub = ReturnType<typeof createStreamHub>;

/** The latest game row, whatever its status — the one /host projects (INV-4: at most one). */
export function latestGame(
  db: Database,
): { id: number; quiz_id: number; status: string; phase: string; current_question_id: number | null } | undefined {
  return db
    .prepare(
      'SELECT id, quiz_id, status, phase, current_question_id FROM game ORDER BY id DESC LIMIT 1',
    )
    .get() as
    | { id: number; quiz_id: number; status: string; phase: string; current_question_id: number | null }
    | undefined;
}

/**
 * Per-player scores for one game, best first (the standings ranking).
 * Story 3.2 seam: no answer rows exist yet, so every score is 0 — the same
 * query picks the speed-weighted points up the moment answers land.
 */
export function scoreRows(db: Database, gameId: number): ScoreRow[] {
  return db
    .prepare(
      `SELECT p.name, p.avatar_id,
              COALESCE((SELECT SUM(a.points) FROM answer a WHERE a.participant_id = p.id), 0) AS score
       FROM participant p WHERE p.game_id = ?
       ORDER BY score DESC, p.joined_at, p.id`,
    )
    .all(gameId) as ScoreRow[];
}

/** The `game` event payload — the source of truth every (re)connect reconciles from. */
export function gameSnapshot(
  db: Database,
  game: { id: number; status: string; phase: string; current_question_id: number | null },
): GameSnapshot {
  const questionIndex = game.current_question_id
    ? ((db.prepare('SELECT position FROM question WHERE id = ?').get(game.current_question_id) as
        | { position: number }
        | undefined)?.position ?? null)
    : null;
  return {
    status: game.status as GameStatus,
    phase: game.phase as GamePhase,
    question_index: questionIndex,
    scores: scoreRows(db, game.id),
  };
}

/** 1-based position of a question, for the event payloads' `index`. */
export const questionPosition = (db: Database, questionId: number): number | undefined =>
  (db.prepare('SELECT position FROM question WHERE id = ?').get(questionId) as
    | { position: number }
    | undefined)?.position;

/** The single correct choice of a question (INV-3 — E01 stores exactly one). */
export const correctChoiceId = (db: Database, questionId: number): number | undefined =>
  (db.prepare('SELECT id FROM choice WHERE question_id = ? AND is_correct = 1').get(questionId) as
    | { id: number }
    | undefined)?.id;

/**
 * The answering player's own outcome at the reveal. No answer row (missed
 * question) → undefined: the contract omits `result` then, and the phone
 * renders « Pas de réponse — 0 pt ».
 */
const personalResult = (
  db: Database,
  gameId: number,
  questionId: number,
  playerUuid: string,
): PersonalResult | undefined => {
  const participant = db
    .prepare('SELECT id FROM participant WHERE game_id = ? AND player_uuid = ?')
    .get(gameId, playerUuid) as { id: number } | undefined;
  if (!participant) return undefined;
  const row = db
    .prepare(
      `SELECT a.choice_id, a.points, a.position, c.is_correct
       FROM answer a JOIN choice c ON c.id = a.choice_id
       WHERE a.game_id = ? AND a.question_id = ? AND a.participant_id = ?`,
    )
    .get(gameId, questionId, participant.id) as
    | { choice_id: number; points: number; position: number; is_correct: number }
    | undefined;
  if (!row) return undefined;
  // Hugo, 2026-12-07: « 1er = premier à avoir trouvé » — the displayed rank
  // counts correct answers only; a wrong tap keeps no rank (null).
  const rank =
    row.is_correct === 1
      ? 1 +
        (
          db
            .prepare(
              `SELECT COUNT(*) AS n
               FROM answer a2 JOIN choice c2 ON c2.id = a2.choice_id
               WHERE a2.game_id = ? AND a2.question_id = ? AND a2.position < ? AND c2.is_correct = 1`,
            )
            .get(gameId, questionId, row.position) as { n: number }
        ).n
      : null;
  return {
    choice_id: row.choice_id,
    correct: row.is_correct === 1,
    points: row.points,
    position: rank,
  };
};

/**
 * The `reveal` event payload for one connection — the single correct choice
 * (INV-3) plus the answering player's own `result` (absent for a missed
 * question and for the host/aggregate). One builder for the live broadcast
 * AND the connect-time replay, so the payload shape has exactly one source.
 * `null` when no question is current or INV-3 is broken upstream.
 */
export function revealPayload(
  db: Database,
  game: { id: number; current_question_id: number | null },
  playerUuid: string | undefined,
): RevealEvent | null {
  const questionId = game.current_question_id;
  if (questionId === null) return null;
  const correct = correctChoiceId(db, questionId);
  if (correct === undefined) return null;
  const result =
    playerUuid === undefined ? undefined : personalResult(db, game.id, questionId, playerUuid);
  return {
    index: questionPosition(db, questionId) ?? 0,
    correct_choice_id: correct,
    ...(result ? { result } : {}),
  };
}

/**
 * The connect-time replay of E03's podium push (E04 end screen): a phone that
 * (re)connects after the game ended gets the podium-phase snapshot but no
 * rank from it — this event re-carries its own `you.rank`, the same value the
 * live push delivered, so the end screen lands on rank + recap CTA. The
 * ranking query is copied verbatim from live.ts's advance block (recap.ts
 * precedent — this story must not touch the live loop); test 2 of
 * recap.test.ts pins the two against each other. `null` when the uuid never
 * joined the ended game — a stranger gets no podium replay and /play keeps
 * its French no-game screen.
 */
export function podiumPayload(
  db: Database,
  game: { id: number },
  playerUuid: string,
): PodiumEvent | null {
  const ranking = db
    .prepare(
      `SELECT p.player_uuid, p.name, p.avatar_id,
              COALESCE((SELECT SUM(a.points) FROM answer a WHERE a.participant_id = p.id), 0) AS score
       FROM participant p WHERE p.game_id = ?
       ORDER BY score DESC, p.joined_at, p.id`,
    )
    .all(game.id) as { player_uuid: string; name: string; avatar_id: number; score: number }[];
  const rank = ranking.findIndex((row) => row.player_uuid === playerUuid) + 1;
  if (rank === 0) return null;
  const top3 = ranking.slice(0, 3).map(({ name, avatar_id, score }) => ({ name, avatar_id, score }));
  return { top3, you: { rank } };
}
