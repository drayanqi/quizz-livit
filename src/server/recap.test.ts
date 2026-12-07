import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join as joinPath } from 'node:path';
import Database from 'better-sqlite3';
import { buildApp } from './app.ts';
import type { GameSnapshot, PodiumEvent, RecapPayload, RecapQuestion, RecapStandingRow } from '../shared/types.ts';

const PASSWORD = 'mot-de-passe-soiree';
const UUID_A = '3fa85f64-5717-45c2-b3fc-2c963f66afa6';
const UUID_B = '6ec0bd7f-11c0-43da-975e-2a8ad9ebae0b';
const UUID_C = '08994f26-5b4a-4b9d-8a92-3a9c4f6b7c21';
const UUID_D = 'c9bf9e57-1685-4c89-bafb-ff5af830be8a'; // well-formed, never joins

interface Ctx {
  app: Awaited<ReturnType<typeof buildApp>>;
  dir: string;
}

const tempDir = (prefix: string): string => mkdtempSync(joinPath(tmpdir(), prefix));

const createGame = (app: Ctx['app'], quizId: number) =>
  app.inject({ method: 'POST', url: '/api/host/game', payload: { quiz_id: quizId } });

const startGame = (app: Ctx['app'], hostToken: string) =>
  app.inject({ method: 'POST', url: '/api/host/game/start', payload: { host_token: hostToken } });

const advance = (app: Ctx['app'], hostToken: string) =>
  app.inject({ method: 'POST', url: '/api/host/game/advance', payload: { host_token: hostToken } });

const join = (app: Ctx['app'], uuid: string, name: string) =>
  app.inject({
    method: 'POST',
    url: '/api/join',
    payload: { player_uuid: uuid, name, avatar_id: 3 },
  });

const answer = (app: Ctx['app'], body: Record<string, unknown>) =>
  app.inject({ method: 'POST', url: '/api/answers', payload: body });

const recap = (app: Ctx['app'], playerUuid: string) =>
  app.inject({ method: 'GET', url: `/api/recap?player_uuid=${playerUuid}` });

/** Seeds a one-question quiz (correct = choice 1) — the shortest walk to a podium. */
function seedOneQuestionQuiz(
  dir: string,
  name: string,
  text: string,
): { quizId: number; questionId: number; correctId: number; wrongId: number } {
  const db = new Database(joinPath(dir, 'quizz.db'));
  try {
    const now = new Date().toISOString();
    const quizId = Number(
      db.prepare('INSERT INTO quiz (name, created_at, updated_at) VALUES (?, ?, ?)').run(name, now, now)
        .lastInsertRowid,
    );
    const questionId = Number(
      db
        .prepare('INSERT INTO question (quiz_id, position, text, photo, created_at) VALUES (?, 1, ?, NULL, ?)')
        .run(quizId, text, now).lastInsertRowid,
    );
    const correctId = Number(
      db.prepare('INSERT INTO choice (question_id, position, text, is_correct) VALUES (?, 1, ?, 1)').run(questionId, 'Bonne réponse').lastInsertRowid,
    );
    const wrongId = Number(
      db.prepare('INSERT INTO choice (question_id, position, text, is_correct) VALUES (?, 2, ?, 0)').run(questionId, 'Mauvaise réponse').lastInsertRowid,
    );
    return { quizId, questionId, correctId, wrongId };
  } finally {
    db.close();
  }
}

/** Real-socket variant of withApp — the podium resync rides the live SSE transport. */
async function withServer(
  fn: (ctx: { app: Ctx['app']; base: string; dir: string }) => Promise<void>,
): Promise<void> {
  const dir = tempDir('quizz-livit-recap-sse-');
  const app = await buildApp({ dataDir: dir, adminPassword: PASSWORD, webDist: null });
  await app.listen({ port: 0, host: '127.0.0.1' });
  const address = app.server.address();
  const base = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`;
  try {
    await fn({ app, base, dir });
  } finally {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Rejects if the event takes longer than `ms`. (Copied from live.test.ts.) */
function within<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`no event within ${ms} ms`)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

/** Reads SSE blocks from a fetch body, skipping comments and retry hints. (Copied from live.test.ts.) */
function sseReader(body: ReadableStream<Uint8Array>): {
  next(): Promise<{ event: string; data: string }>;
} {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  return {
    async next(): Promise<{ event: string; data: string }> {
      for (;;) {
        const boundary = buffer.indexOf('\n\n');
        if (boundary !== -1) {
          const block = buffer.slice(0, boundary);
          buffer = buffer.slice(boundary + 2);
          const event = /^event: (.*)$/m.exec(block)?.[1];
          if (event === undefined) continue; // comment or retry hint
          return { event, data: /^data: (.*)$/m.exec(block)?.[1] ?? '' };
        }
        const { value, done } = await reader.read();
        if (done) throw new Error('stream ended');
        buffer += decoder.decode(value, { stream: true });
      }
    },
  };
}

/** The next event with the given name, skipping any others. (Copied from live.test.ts.) */
async function nextEvent(
  reader: ReturnType<typeof sseReader>,
  name: string,
): Promise<{ event: string; data: string }> {
  for (;;) {
    const event = await reader.next();
    if (event.event === name) return event;
  }
}

/** Seeds a 3-question quiz (correct = choice 1), a photo on question 1 only. */
function seedQuiz(dir: string): {
  quizId: number;
  questionIds: number[];
  correctIds: number[];
  wrongIds: number[];
} {
  const db = new Database(joinPath(dir, 'quizz.db'));
  try {
    const now = new Date().toISOString();
    const quiz = db
      .prepare('INSERT INTO quiz (name, created_at, updated_at) VALUES (?, ?, ?)')
      .run('Quiz de la soirée', now, now);
    const quizId = Number(quiz.lastInsertRowid);
    const insertQuestion = db.prepare(
      'INSERT INTO question (quiz_id, position, text, photo, created_at) VALUES (?, ?, ?, ?, ?)',
    );
    const insertChoice = db.prepare(
      'INSERT INTO choice (question_id, position, text, is_correct) VALUES (?, ?, ?, ?)',
    );
    const questionIds: number[] = [];
    const correctIds: number[] = [];
    const wrongIds: number[] = [];
    for (let i = 1; i <= 3; i += 1) {
      const row = insertQuestion.run(quizId, i, `Question ${i}`, i === 1 ? Buffer.from('photo-1') : null, now);
      const questionId = Number(row.lastInsertRowid);
      questionIds.push(questionId);
      for (let j = 1; j <= 4; j += 1) {
        const choice = insertChoice.run(questionId, j, `Réponse ${j}`, j === 1 ? 1 : 0);
        if (j === 1) correctIds.push(Number(choice.lastInsertRowid));
        if (j === 2) wrongIds.push(Number(choice.lastInsertRowid));
      }
    }
    return { quizId, questionIds, correctIds, wrongIds };
  } finally {
    db.close();
  }
}

function answerRows(dir: string) {
  const db = new Database(joinPath(dir, 'quizz.db'));
  try {
    return db
      .prepare(
        `SELECT question_id, participant_id, choice_id, answered_at, remaining_ms, points, position
         FROM answer ORDER BY id`,
      )
      .all() as {
      question_id: number;
      participant_id: number;
      choice_id: number;
      answered_at: string;
      remaining_ms: number;
      points: number;
      position: number;
    }[];
  } finally {
    db.close();
  }
}

function gameRow(dir: string) {
  const db = new Database(joinPath(dir, 'quizz.db'));
  try {
    return db
      .prepare(
        `SELECT id, quiz_id, status, host_token, phase, current_question_id,
                question_opened_at, question_reveal_at FROM game ORDER BY id DESC LIMIT 1`,
      )
      .get() as {
      id: number;
      quiz_id: number;
      status: string;
      host_token: string;
      phase: string;
      current_question_id: number | null;
      question_opened_at: string | null;
      question_reveal_at: string | null;
    };
  } finally {
    db.close();
  }
}

/** The recap entry of an answered question (the seed puts a photo on question 1 only). */
const hit = (
  questionIds: number[],
  index: number,
  choiceId: number,
  correct: boolean,
  positionRank: number | null,
  points: number,
): RecapQuestion => ({
  question_id: questionIds[index],
  position: index + 1,
  text: `Question ${index + 1}`,
  photo_url: index === 0 ? `/media/photos/${questionIds[0]}` : null,
  answered: true,
  choice_id: choiceId,
  correct,
  position_rank: positionRank,
  points,
});

/** The recap entry of a missed question — the null trio and 0 points. */
const miss = (questionIds: number[], index: number): RecapQuestion => ({
  question_id: questionIds[index],
  position: index + 1,
  text: `Question ${index + 1}`,
  photo_url: index === 0 ? `/media/photos/${questionIds[0]}` : null,
  answered: false,
  choice_id: null,
  correct: null,
  position_rank: null,
  points: 0,
});

const payloadOf = (
  quizId: number,
  rank: number,
  score: number,
  questions: RecapQuestion[],
  standings: RecapStandingRow[],
): RecapPayload => ({
  quiz: { id: quizId, name: 'Quiz de la soirée' },
  rank,
  score,
  questions,
  standings,
});

/** The « classement complet » — everyone in this suite joins with avatar 3. */
const standingsOf = (...rows: { name: string; score: number }[]): RecapStandingRow[] =>
  rows.map((row, index) => ({ rank: index + 1, ...row, avatar_id: 3 }));

/**
 * The whole matrix on one scripted 3-question game, 3 players, mocked Date:
 * full-payload deepEqual (exact keys, question order, rank/score math), the
 * wrong-answer entry, the missed entries (including a question the game never
 * opened), unknown + malformed uuid envelopes, the read-only assertion and
 * the AD-4 restart payload equality.
 */
test('the recap replays the played game question by question, read-only and restart-stable (E04)', async (t) => {
  // Only Date is mocked: the answer timestamps and scoring freeze like in a
  // real evening; no SSE is opened, so no other timers matter.
  t.mock.timers.enable({ apis: ['Date'] });
  const dir = tempDir('quizz-livit-recap-');
  const appA = await buildApp({ dataDir: dir, adminPassword: PASSWORD, webDist: null });
  let beforeRestart: RecapPayload | undefined;
  try {
    const { quizId, questionIds, correctIds, wrongIds } = seedQuiz(dir);
    const created = (await createGame(appA, quizId)).json() as { host_token: string };
    await join(appA, UUID_A, 'Léa');
    await join(appA, UUID_B, 'Karim');
    await join(appA, UUID_C, 'Anaïs');
    assert.equal((await startGame(appA, created.host_token)).statusCode, 200);

    // Q1 — Léa correct 1 s in: 500 + round(500 × 14 000 / 15 000) = 967, 1st.
    t.mock.timers.tick(1_000);
    assert.equal(
      (await answer(appA, {
        player_uuid: UUID_A,
        question_id: questionIds[0],
        choice_id: correctIds[0],
      })).statusCode,
      200,
    );
    // 14 s in: Karim correct → 533 (2nd), Anaïs wrong → 0 (3rd). The room is
    // complete, so the reveal fires by itself (E03's all-answered rule).
    t.mock.timers.tick(13_000);
    assert.equal(
      (await answer(appA, {
        player_uuid: UUID_B,
        question_id: questionIds[0],
        choice_id: correctIds[0],
      })).statusCode,
      200,
    );
    assert.equal(
      (await answer(appA, {
        player_uuid: UUID_C,
        question_id: questionIds[0],
        choice_id: wrongIds[0],
      })).statusCode,
      200,
    );
    await advance(appA, created.host_token); // reveal → standings
    await advance(appA, created.host_token); // standings → question 2 opens

    // Mid-game fetch — question 2 has no answer yet and question 3 was never
    // opened: both honestly show as missed (no game-status gate).
    const midBefore = { answers: answerRows(dir), game: gameRow(dir) };
    const mid = await recap(appA, UUID_A);
    assert.equal(mid.statusCode, 200);
    assert.deepEqual(mid.json(), payloadOf(quizId, 1, 967, [
      hit(questionIds, 0, correctIds[0], true, 1, 967),
      miss(questionIds, 1),
      miss(questionIds, 2),
    ], standingsOf(
      { name: 'Léa', score: 967 },
      { name: 'Karim', score: 533 },
      { name: 'Anaïs', score: 0 },
    )));
    assert.deepEqual(
      { answers: answerRows(dir), game: gameRow(dir) },
      midBefore,
      'the read path wrote nothing',
    );

    // Q2 — Karim correct 1 s in (967, 1st), Léa wrong 14 s in (0, 2nd);
    // Anaïs never taps. The host advance chains reveal → standings → Q3.
    t.mock.timers.tick(1_000);
    assert.equal(
      (await answer(appA, {
        player_uuid: UUID_B,
        question_id: questionIds[1],
        choice_id: correctIds[1],
      })).statusCode,
      200,
    );
    t.mock.timers.tick(13_000);
    assert.equal(
      (await answer(appA, {
        player_uuid: UUID_A,
        question_id: questionIds[1],
        choice_id: wrongIds[1],
      })).statusCode,
      200,
    );
    await advance(appA, created.host_token); // reveal
    await advance(appA, created.host_token); // standings
    await advance(appA, created.host_token); // question 3 opens
    // Q3 — nobody answers: three advances walk reveal → standings → podium.
    await advance(appA, created.host_token);
    await advance(appA, created.host_token);
    await advance(appA, created.host_token);

    // Final scores: Karim 533 + 967 = 1 500, Léa 967 + 0 = 967, Anaïs 0.
    const recorded = { answers: answerRows(dir), game: gameRow(dir) };
    assert.equal(gameRow(dir).status, 'ended');

    const lea = await recap(appA, UUID_A);
    assert.equal(lea.statusCode, 200);
    assert.deepEqual(lea.json(), payloadOf(quizId, 2, 967, [
      hit(questionIds, 0, correctIds[0], true, 1, 967),
      hit(questionIds, 1, wrongIds[1], false, null, 0),
      miss(questionIds, 2),
    ], standingsOf(
      { name: 'Karim', score: 1500 },
      { name: 'Léa', score: 967 },
      { name: 'Anaïs', score: 0 },
    )));

    const karim = await recap(appA, UUID_B);
    assert.equal(karim.statusCode, 200);
    assert.deepEqual(karim.json(), payloadOf(quizId, 1, 1500, [
      hit(questionIds, 0, correctIds[0], true, 2, 533),
      hit(questionIds, 1, correctIds[1], true, 1, 967),
      miss(questionIds, 2),
    ], standingsOf(
      { name: 'Karim', score: 1500 },
      { name: 'Léa', score: 967 },
      { name: 'Anaïs', score: 0 },
    )));

    const anais = await recap(appA, UUID_C);
    assert.equal(anais.statusCode, 200);
    assert.deepEqual(anais.json(), payloadOf(quizId, 3, 0, [
      hit(questionIds, 0, wrongIds[0], false, null, 0),
      miss(questionIds, 1),
      miss(questionIds, 2),
    ], standingsOf(
      { name: 'Karim', score: 1500 },
      { name: 'Léa', score: 967 },
      { name: 'Anaïs', score: 0 },
    )));

    // INV-5 — a well-formed uuid that never joined: 404, French envelope.
    const unknown = await recap(appA, UUID_D);
    assert.equal(unknown.statusCode, 404);
    assert.equal(unknown.json().error.code, 'NOT_FOUND');
    assert.match(unknown.json().error.message, /Aucune partie/);
    // Malformed uuid: 400 INVALID_UUID, French envelope.
    const malformed = await recap(appA, 'not-a-uuid');
    assert.equal(malformed.statusCode, 400);
    assert.equal(malformed.json().error.code, 'INVALID_UUID');
    assert.match(malformed.json().error.message, /invalide/i);

    assert.deepEqual(
      { answers: answerRows(dir), game: gameRow(dir) },
      recorded,
      'recaps and refusals alike mutated nothing',
    );
    beforeRestart = structuredClone(lea.json()) as RecapPayload;
  } finally {
    await appA.close();
  }

  // AD-4 — a new app instance on the same data dir: identical payload.
  const appB = await buildApp({ dataDir: dir, adminPassword: PASSWORD, webDist: null });
  try {
    const after = await recap(appB, UUID_A);
    assert.equal(after.statusCode, 200);
    assert.deepEqual(after.json(), beforeRestart);
  } finally {
    await appB.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

/**
 * The end-screen road (E04-REQ-05): no stream was open when the podium pushed
 * — the phone was reloading — so each participant's FRESH connection must
 * resync it: the podium-phase snapshot first, then a podium replay carrying
 * their own `you.rank`. A uuid that never joined (and the host) get the
 * snapshot only, so /play keeps its French no-game screen.
 */
test('a phone reconnecting after the podium resyncs its rank; strangers get no replay (E04-REQ-05)', async (t) => {
  t.mock.timers.enable({ apis: ['Date'] });
  await withServer(async ({ app, base, dir }) => {
    const { quizId, questionId, correctId, wrongId } = seedOneQuestionQuiz(
      dir,
      'Quiz de la soirée',
      'La seule question',
    );
    const created = (await createGame(app, quizId)).json() as { host_token: string };
    await join(app, UUID_A, 'Léa');
    await join(app, UUID_B, 'Karim');
    await join(app, UUID_C, 'Anaïs');
    assert.equal((await startGame(app, created.host_token)).statusCode, 200);

    // Léa correct 1 s in (967, 1st); 14 s in Karim correct (533, 2nd) and
    // Anaïs wrong (0, 3rd) — the full room answered, the reveal fires alone.
    t.mock.timers.tick(1_000);
    assert.equal(
      (await answer(app, { player_uuid: UUID_A, question_id: questionId, choice_id: correctId }))
        .statusCode,
      200,
    );
    t.mock.timers.tick(13_000);
    assert.equal(
      (await answer(app, { player_uuid: UUID_B, question_id: questionId, choice_id: correctId }))
        .statusCode,
      200,
    );
    assert.equal(
      (await answer(app, { player_uuid: UUID_C, question_id: questionId, choice_id: wrongId }))
        .statusCode,
      200,
    );
    await advance(app, created.host_token); // reveal → standings
    await advance(app, created.host_token); // standings → podium (last standings)

    // Nobody was connected during the push — the reload premise. Fresh
    // connections now, one per phone, each asserting the contract's ordering:
    // the `game` snapshot first, the podium replay second.
    const expectedRanks: [string, number, string][] = [
      [UUID_A, 1, 'Léa'],
      [UUID_B, 2, 'Karim'],
      [UUID_C, 3, 'Anaïs'],
    ];
    const controllers = expectedRanks.map(() => new AbortController());
    try {
      const resynced = await Promise.all(
        expectedRanks.map(async ([uuid, rank, name], i) => {
          const stream = await fetch(`${base}/api/stream?player=${uuid}`, {
            signal: controllers[i].signal,
            headers: { accept: 'text/event-stream' },
          });
          assert.equal(stream.status, 200);
          const events = sseReader(stream.body!);
          const snapshot = await within(events.next(), 1000);
          assert.equal(snapshot.event, 'game', `${name}: the snapshot rides first`);
          const view = JSON.parse(snapshot.data) as GameSnapshot;
          assert.equal(view.status, 'ended');
          assert.equal(view.phase, 'podium');
          assert.equal(view.question_index, null);
          const podium = await within(events.next(), 1000);
          assert.equal(podium.event, 'podium', `${name}: the rank replays right after`);
          const payload = JSON.parse(podium.data) as PodiumEvent;
          assert.deepEqual(payload.top3.map((row) => row.name), ['Léa', 'Karim', 'Anaïs']);
          assert.deepEqual(payload.you, { rank }, `${name}: their own podium rank`);
          return payload;
        }),
      );

      // The replayed rank is the same value the recap endpoint carries — the
      // CTA's destination and the end screen cannot disagree.
      const lea = await recap(app, UUID_A);
      assert.equal(lea.statusCode, 200);
      assert.equal((lea.json() as RecapPayload).rank, resynced[0].you?.rank);

      // A well-formed uuid that never joined: snapshot only, no podium event.
      const strangerController = new AbortController();
      controllers.push(strangerController);
      const stranger = await fetch(`${base}/api/stream?player=${UUID_D}`, {
        signal: strangerController.signal,
        headers: { accept: 'text/event-stream' },
      });
      const strangerEvents = sseReader(stranger.body!);
      const strangerSnapshot = await within(strangerEvents.next(), 1000);
      assert.equal(strangerSnapshot.event, 'game');
      await assert.rejects(within(strangerEvents.next(), 300), 'no podium replay for a stranger');

      // The host connection keeps its aggregate-only view: no personal replay.
      const hostController = new AbortController();
      controllers.push(hostController);
      const host = await fetch(`${base}/api/stream?role=host`, {
        signal: hostController.signal,
        headers: { accept: 'text/event-stream' },
      });
      const hostEvents = sseReader(host.body!);
      assert.equal((await within(hostEvents.next(), 1000)).event, 'game');
      await assert.rejects(within(hostEvents.next(), 300), 'no podium replay for the host');
    } finally {
      // The hijacked requests would deadlock app.close() — drop the streams first.
      for (const controller of controllers) controller.abort();
    }
  });
});

/**
 * The multi-game seam 4.1's review flagged untested: a uuid that played game 1
 * and later game 2 gets game 2's recap — quiz, rank (equal to game 2's live
 * podium push) and questions — never an earlier game's.
 */
test('the recap follows the latest played game, rank equal to its podium push (E04-REQ-05)', async (t) => {
  t.mock.timers.enable({ apis: ['Date'] });
  await withServer(async ({ app, base, dir }) => {
    // Game 1 — Léa alone, correct: rank 1, 967 pts.
    const first = seedOneQuestionQuiz(dir, 'Quiz uno', 'La question du premier quiz');
    const created1 = (await createGame(app, first.quizId)).json() as { host_token: string };
    await join(app, UUID_A, 'Léa');
    assert.equal((await startGame(app, created1.host_token)).statusCode, 200);
    t.mock.timers.tick(1_000);
    assert.equal(
      (await answer(app, {
        player_uuid: UUID_A,
        question_id: first.questionId,
        choice_id: first.correctId,
      })).statusCode,
      200,
    );
    await advance(app, created1.host_token); // reveal → standings
    await advance(app, created1.host_token); // standings → podium

    const game1 = await recap(app, UUID_A);
    assert.equal(game1.statusCode, 200);
    assert.deepEqual(game1.json(), {
      quiz: { id: first.quizId, name: 'Quiz uno' },
      rank: 1,
      score: 967,
      questions: [
        {
          question_id: first.questionId,
          position: 1,
          text: 'La question du premier quiz',
          photo_url: null,
          answered: true,
          choice_id: first.correctId,
          correct: true,
          position_rank: 1,
          points: 967,
        },
      ],
      standings: [{ rank: 1, name: 'Léa', avatar_id: 3, score: 967 }],
    } satisfies RecapPayload);

    // Game 2 — same uuid re-joins with Anaïs; Léa is wrong and slow, Anaïs
    // correct: Anaïs 1st (933), Léa 2nd. INV-4 allows it: game 1 has ended.
    const second = seedOneQuestionQuiz(dir, 'Quiz deux', 'La question du second quiz');
    const created2 = (await createGame(app, second.quizId)).json() as { host_token: string };
    await join(app, UUID_A, 'Léa');
    await join(app, UUID_C, 'Anaïs');

    // Léa's stream rides the whole end of game 2 to catch the live push.
    const controller = new AbortController();
    try {
      assert.equal((await startGame(app, created2.host_token)).statusCode, 200);
      const stream = await fetch(`${base}/api/stream?player=${UUID_A}`, {
        signal: controller.signal,
        headers: { accept: 'text/event-stream' },
      });
      const events = sseReader(stream.body!);
      t.mock.timers.tick(1_000);
      assert.equal(
        (await answer(app, {
          player_uuid: UUID_A,
          question_id: second.questionId,
          choice_id: second.wrongId,
        })).statusCode,
        200,
      );
      t.mock.timers.tick(1_000);
      assert.equal(
        (await answer(app, {
          player_uuid: UUID_C,
          question_id: second.questionId,
          choice_id: second.correctId,
        })).statusCode,
        200,
      );
      await advance(app, created2.host_token); // reveal → standings
      await advance(app, created2.host_token); // standings → podium
      const livePodium = JSON.parse((await within(nextEvent(events, 'podium'), 1000)).data) as PodiumEvent;
      assert.deepEqual(livePodium.you, { rank: 2 }, 'the live push carries Léa’s new rank');

      // The recap now describes game 2 — the latest participant row, not the
      // earlier game — and its rank is the value the podium push carried.
      const game2 = await recap(app, UUID_A);
      assert.equal(game2.statusCode, 200);
      assert.deepEqual(game2.json(), {
        quiz: { id: second.quizId, name: 'Quiz deux' },
        rank: livePodium.you!.rank,
        score: 0,
        questions: [
          {
            question_id: second.questionId,
            position: 1,
            text: 'La question du second quiz',
            photo_url: null,
            answered: true,
            choice_id: second.wrongId,
            correct: false,
            position_rank: null,
            points: 0,
          },
        ],
        standings: [
          { rank: 1, name: 'Anaïs', avatar_id: 3, score: 933 },
          { rank: 2, name: 'Léa', avatar_id: 3, score: 0 },
        ],
      } satisfies RecapPayload);

      // And the reload resync agrees: snapshot podium, replay rank 2.
      const reloaded = await fetch(`${base}/api/stream?player=${UUID_A}`, {
        signal: controller.signal,
        headers: { accept: 'text/event-stream' },
      });
      const reloadEvents = sseReader(reloaded.body!);
      const snapshot = await within(reloadEvents.next(), 1000);
      assert.equal(snapshot.event, 'game');
      assert.equal((JSON.parse(snapshot.data) as GameSnapshot).phase, 'podium');
      const replay = JSON.parse((await within(reloadEvents.next(), 1000)).data) as PodiumEvent;
      assert.deepEqual(replay.you, { rank: 2 });
      controller.abort();
    } finally {
      // The hijacked request would deadlock app.close() — drop the stream first.
      controller.abort();
    }
  });
});

test('the recap rank counts correct answers only — « 1er = premier à avoir trouvé » (Hugo, 2026-12-07)', async () => {
  const dir = tempDir('quizz-livit-recap-rank-');
  const app = await buildApp({ dataDir: dir, adminPassword: PASSWORD, webDist: null });
  try {
    const { quizId, questionIds, correctIds, wrongIds } = seedQuiz(dir);
    const created = (await createGame(app, quizId)).json() as { host_token: string };
    await join(app, UUID_A, 'Léa');
    await join(app, UUID_B, 'Karim');
    assert.equal((await startGame(app, created.host_token)).statusCode, 200);

    // Léa taps a wrong choice first (arrival 1); Karim finds the answer second
    // (arrival 2): his displayed rank is « 1er » — the count is over correct
    // answers, not all taps. Two of two joined: the reveal fires by itself.
    assert.equal(
      (await answer(app, { player_uuid: UUID_A, question_id: questionIds[0], choice_id: wrongIds[0] }))
        .statusCode,
      200,
    );
    assert.equal(
      (await answer(app, { player_uuid: UUID_B, question_id: questionIds[0], choice_id: correctIds[0] }))
        .statusCode,
      200,
    );

    const karim = await recap(app, UUID_B);
    assert.equal(karim.statusCode, 200);
    const karimBody = karim.json() as RecapPayload;
    assert.equal(karimBody.questions[0].correct, true);
    assert.equal(karimBody.questions[0].position_rank, 1);

    // And a wrong answer keeps no rank at all.
    const lea = await recap(app, UUID_A);
    assert.equal((lea.json() as RecapPayload).questions[0].position_rank, null);
  } finally {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
