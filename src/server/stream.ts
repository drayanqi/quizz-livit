import type { ServerResponse } from 'node:http';
import type { Database } from 'better-sqlite3';
import type { GamePhase, GameSnapshot, GameStatus, ScoreRow } from '../shared/types.ts';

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
