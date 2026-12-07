import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join as joinPath } from 'node:path';
import Database from 'better-sqlite3';
import { buildApp } from './app.ts';
import type { RecapPayload, RecapQuestion } from '../shared/types.ts';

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
  positionRank: number,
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
): RecapPayload => ({
  quiz: { id: quizId, name: 'Quiz de la soirée' },
  rank,
  score,
  questions,
});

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
    ]));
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
      hit(questionIds, 1, wrongIds[1], false, 2, 0),
      miss(questionIds, 2),
    ]));

    const karim = await recap(appA, UUID_B);
    assert.equal(karim.statusCode, 200);
    assert.deepEqual(karim.json(), payloadOf(quizId, 1, 1500, [
      hit(questionIds, 0, correctIds[0], true, 2, 533),
      hit(questionIds, 1, correctIds[1], true, 1, 967),
      miss(questionIds, 2),
    ]));

    const anais = await recap(appA, UUID_C);
    assert.equal(anais.statusCode, 200);
    assert.deepEqual(anais.json(), payloadOf(quizId, 3, 0, [
      hit(questionIds, 0, wrongIds[0], false, 3, 0),
      miss(questionIds, 1),
      miss(questionIds, 2),
    ]));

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
