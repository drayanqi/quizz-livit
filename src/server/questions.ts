import type { FastifyInstance, FastifyRequest } from 'fastify';
import multipart from '@fastify/multipart';
import type { Database } from 'better-sqlite3';

// E01-REQ-14 (Hugo, 2026-12-07): photos over 2 Mo refused server-side, no downscaling.
const MAX_PHOTO_BYTES = 2 * 1024 * 1024;
/** 2 Mo photo + multipart/form overhead, above Fastify's 1 MiB default — the
 * route's own French 2 Mo check must govern, never the framework body limit
 * (a 413 here shadowed E01-REQ-14's clean refusal in prod). */
const PHOTO_BODY_LIMIT = 3 * 1024 * 1024;
// E01-REQ-15: a quiz holds at most 100 questions.
const MAX_QUESTIONS = 100;

const isoNow = () => new Date().toISOString();

interface Err {
  status: number;
  code: string;
  message: string;
}

interface Parsed {
  ok: true;
  text: string;
  choices: string[];
  correct: number;
  photo: Buffer | null;
}

type ParseResult = Parsed | { ok: false; err: Err };

const fail = (status: number, code: string, message: string): ParseResult => ({
  ok: false,
  err: { status, code, message },
});

/**
 * Validates the shared question payload. JSON bodies use
 * `{ text, choices: [4 strings], correct: 0..3 }`; multipart forms use the
 * fields `text`, `choice_0..choice_3`, `correct` plus an optional photo file.
 */
function validate(body: {
  text?: unknown;
  choices?: unknown;
  correct?: unknown;
  photo?: Buffer | null;
}): ParseResult {
  const text = typeof body.text === 'string' ? body.text.trim() : '';
  if (!text) return fail(400, 'INVALID_QUESTION', 'Écris ta question.');
  if (!Array.isArray(body.choices) || body.choices.length !== 4) {
    return fail(400, 'INVALID_QUESTION', 'Il faut exactement 4 réponses.');
  }
  const choices = body.choices.map((c) => (typeof c === 'string' ? c.trim() : ''));
  if (choices.some((c) => c.length === 0)) {
    return fail(400, 'INVALID_QUESTION', 'Remplis les 4 réponses.');
  }
  const correct = body.correct;
  if (
    typeof correct !== 'number' ||
    !Number.isInteger(correct) ||
    correct < 0 ||
    correct > 3
  ) {
    // E01-REQ-11 — exact editor string.
    return fail(400, 'NO_CORRECT_MARK', 'Marque la bonne réponse');
  }
  const photo = Buffer.isBuffer(body.photo) && body.photo.length > 0 ? body.photo : null;
  return { ok: true, text, choices, correct, photo };
}

/**
 * E01-REQ-14 — a multipart photo over the limit arrives truncated (busboy
 * `limits.fileSize`); drain the request, then refuse with the exact string.
 */
async function readMultipart(req: FastifyRequest): Promise<ParseResult> {
  const fields: Record<string, string> = {};
  let photo: Buffer | null = null;
  let truncated = false;
  try {
    const parts = req.parts();
    for await (const part of parts) {
      if (part.type === 'file') {
        const chunks: Buffer[] = [];
        for await (const chunk of part.file) chunks.push(chunk as Buffer);
        truncated = truncated || part.file.truncated;
        if (chunks.length > 0) photo = Buffer.concat(chunks);
      } else if (typeof part.value === 'string') {
        fields[part.fieldname] = part.value;
      }
    }
  } catch {
    return fail(400, 'INVALID_PHOTO', 'Envoi invalide.');
  }
  if (truncated) {
    return fail(413, 'PHOTO_TOO_HEAVY', 'Photo trop lourde (max 2 Mo)');
  }
  return validate({
    text: fields.text,
    choices: [0, 1, 2, 3].map((i) => fields[`choice_${i}`]),
    correct: fields.correct === undefined ? undefined : Number(fields.correct),
    photo,
  });
}

function fromJson(req: { body: unknown }): ParseResult {
  const body = (req.body ?? {}) as Record<string, unknown>;
  return validate(body);
}

/** Route params are strings; a non-numeric id is a 404, never a bind error. */
export function readId(value: string): number | null {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
}

/** JSON shape shared with the SPA — the BLOB never leaves the server. */
function questionWithChoices(db: Database, id: number) {
  const q = db
    .prepare(
      'SELECT id, position, text, photo IS NOT NULL AS has_photo, created_at FROM question WHERE id = ?',
    )
    .get(id) as
    | { id: number; position: number; text: string; has_photo: number; created_at: string }
    | undefined;
  if (!q) return undefined;
  const choices = (
    db
      .prepare(
        'SELECT id, position, text, is_correct FROM choice WHERE question_id = ? ORDER BY position',
      )
      .all(id) as { id: number; position: number; text: string; is_correct: number }[]
  ).map((c) => ({ ...c, is_correct: c.is_correct === 1 }));
  return { ...q, has_photo: q.has_photo === 1, choices };
}

/**
 * Question endpoints (E01-S2). Registered INSIDE the admin plugin scope so the
 * session guard covers every route here; payload parsing is shared between
 * POST and PATCH (multipart allowed whenever a photo rides along).
 */
export async function questionsRoutes(
  app: FastifyInstance,
  opts: { db: Database },
): Promise<void> {
  const { db } = opts;
  await app.register(multipart, {
    // The limit is enforced by busboy (truncated stream); the handler turns
    // `truncated` into the exact 413 French message (E01-REQ-14).
    throwFileSizeLimit: false,
    limits: { files: 1, fileSize: MAX_PHOTO_BYTES },
  });

  const insertQuestion = db.transaction(
    (quizId: number, text: string, position: number, photo: Buffer | null, choices: string[], correct: number) => {
      const created = isoNow();
      const q = db
        .prepare(
          'INSERT INTO question (quiz_id, position, text, photo, created_at) VALUES (?, ?, ?, ?, ?)',
        )
        .run(quizId, position, text, photo, created);
      const id = Number(q.lastInsertRowid);
      const choice = db.prepare(
        'INSERT INTO choice (question_id, position, text, is_correct) VALUES (?, ?, ?, ?)',
      );
      choices.forEach((c, i) => choice.run(id, i + 1, c, i === correct ? 1 : 0));
      return id;
    },
  );

  // E01-REQ-04 — ordered questions + choices of one quiz.
  app.get('/admin/quizzes/:quizId/questions', async (req, reply) => {
    const quizId = readId((req.params as { quizId: string }).quizId);
    if (quizId === null || !db.prepare('SELECT id FROM quiz WHERE id = ?').get(quizId)) {
      return reply.code(404).send({
        error: { code: 'NOT_FOUND', message: 'Quiz introuvable.' },
      });
    }
    const questions = db
      .prepare(
        'SELECT id, position, text, photo IS NOT NULL AS has_photo, created_at FROM question WHERE quiz_id = ? ORDER BY position',
      )
      .all(quizId) as { id: number; has_photo: number }[];
    const choices = db
      .prepare(
        'SELECT c.id, c.question_id, c.position, c.text, c.is_correct FROM choice c JOIN question q ON q.id = c.question_id WHERE q.quiz_id = ? ORDER BY c.position',
      )
      .all(quizId) as { id: number; question_id: number; position: number; text: string; is_correct: number }[];
    return questions.map((q) => ({
      ...q,
      has_photo: q.has_photo === 1,
      choices: choices
        .filter((c) => c.question_id === q.id)
        .map((c) => ({ id: c.id, position: c.position, text: c.text, is_correct: c.is_correct === 1 })),
    }));
  });

  // E01-REQ-09, E01-REQ-15 — create, multipart when a photo rides along.
  app.post(
    '/admin/quizzes/:quizId/questions',
    { bodyLimit: PHOTO_BODY_LIMIT },
    async (req, reply) => {
    const quizId = readId((req.params as { quizId: string }).quizId);
    if (quizId === null || !db.prepare('SELECT id FROM quiz WHERE id = ?').get(quizId)) {
      return reply.code(404).send({
        error: { code: 'NOT_FOUND', message: 'Quiz introuvable.' },
      });
    }
    const parsed = req.isMultipart() ? await readMultipart(req) : fromJson(req);
    if (!parsed.ok) {
      return reply.code(parsed.err.status).send({ error: { code: parsed.err.code, message: parsed.err.message } });
    }
    const count = db.prepare('SELECT COUNT(*) AS n FROM question WHERE quiz_id = ?').get(quizId) as { n: number };
    if (count.n >= MAX_QUESTIONS) {
      return reply.code(400).send({
        error: { code: 'QUESTION_LIMIT', message: '100 questions maximum par quiz.' },
      });
    }
    const position =
      (db.prepare('SELECT COALESCE(MAX(position), 0) AS max FROM question WHERE quiz_id = ?').get(quizId) as { max: number })
        .max + 1;
    const id = insertQuestion(quizId, parsed.text, position, parsed.photo, parsed.choices, parsed.correct);
    return reply.code(201).send(questionWithChoices(db, id));
  });

  // E01-REQ-09 — update text/choices/mark/photo (full payload, S1 editor always sends it all).
  app.patch(
    '/admin/quizzes/:quizId/questions/:questionId',
    { bodyLimit: PHOTO_BODY_LIMIT },
    async (req, reply) => {
    const quizId = readId((req.params as { quizId: string }).quizId);
    const questionId = readId((req.params as { questionId: string }).questionId);
    const existing =
      quizId !== null &&
      questionId !== null &&
      db.prepare('SELECT id FROM question WHERE id = ? AND quiz_id = ?').get(questionId, quizId);
    if (!existing) {
      return reply.code(404).send({
        error: { code: 'NOT_FOUND', message: 'Question introuvable.' },
      });
    }
    const parsed = req.isMultipart() ? await readMultipart(req) : fromJson(req);
    if (!parsed.ok) {
      return reply.code(parsed.err.status).send({ error: { code: parsed.err.code, message: parsed.err.message } });
    }
    db.transaction(() => {
      db.prepare(
        'UPDATE question SET text = ?, photo = COALESCE(?, photo) WHERE id = ?',
      ).run(parsed.text, parsed.photo, questionId);
      // Choices update IN PLACE (positions 1..4 always exist): answer rows keep
      // their choice ids — a played quiz stays editable (FK-safe, E03 answers).
      const update = db.prepare(
        'UPDATE choice SET text = ?, is_correct = ? WHERE question_id = ? AND position = ?',
      );
      parsed.choices.forEach((c, i) => update.run(c, i === parsed.correct ? 1 : 0, questionId, i + 1));
    })();
    return questionWithChoices(db, questionId);
  });

  // E01-REQ-16 — apply the submitted order at once. The payload must be the
  // full permutation of the quiz's question ids; renumbering 1..N densely is
  // then guaranteed (epic boundary: the admin's client view is trusted).
  app.post('/admin/quizzes/:quizId/reorder', async (req, reply) => {
    const quizId = readId((req.params as { quizId: string }).quizId);
    if (quizId === null || !db.prepare('SELECT id FROM quiz WHERE id = ?').get(quizId)) {
      return reply.code(404).send({
        error: { code: 'NOT_FOUND', message: 'Quiz introuvable.' },
      });
    }
    const body = (req.body ?? {}) as { question_ids?: unknown };
    const submitted = Array.isArray(body.question_ids) ? (body.question_ids as unknown[]) : [];
    const current = db
      .prepare('SELECT id FROM question WHERE quiz_id = ?')
      .all(quizId) as { id: number }[];
    const isFullPermutation =
      submitted.length === current.length &&
      submitted.every((id) => typeof id === 'number' && Number.isInteger(id)) &&
      new Set(submitted as number[]).size === submitted.length &&
      submitted.every((id) => current.some((q) => q.id === id));
    if (!isFullPermutation) {
      return reply.code(400).send({
        error: { code: 'INVALID_ORDER', message: 'Ordre des questions invalide.' },
      });
    }
    db.transaction(() => {
      const update = db.prepare('UPDATE question SET position = ? WHERE id = ?');
      (submitted as number[]).forEach((id, i) => update.run(i + 1, id));
    })();
    return reply.code(204).send();
  });

  // E01-REQ-18 — delete a question; its choices cascade and its photo goes with the row.
  app.delete('/admin/quizzes/:quizId/questions/:questionId', async (req, reply) => {
    const quizId = readId((req.params as { quizId: string }).quizId);
    const questionId = readId((req.params as { questionId: string }).questionId);
    const existing =
      quizId !== null && questionId !== null
        ? (db
            .prepare('SELECT position FROM question WHERE id = ? AND quiz_id = ?')
            .get(questionId, quizId) as { position: number } | undefined)
        : undefined;
    if (!existing) {
      return reply.code(404).send({
        error: { code: 'NOT_FOUND', message: 'Question introuvable.' },
      });
    }
    db.transaction(() => {
      db.prepare('DELETE FROM question WHERE id = ?').run(questionId);
      // Keep positions dense 1-based so the S3 reorder can renumber blindly.
      db.prepare('UPDATE question SET position = position - 1 WHERE quiz_id = ? AND position > ?').run(
        quizId,
        existing.position,
      );
    })();
    return reply.code(204).send();
  });
}

/**
 * E01-REQ-13 / INV-1 — public photo serving, no cookie: consumers preload it
 * for the lobby. PATCH can replace the blob under the same URL, so responses
 * revalidate instead of caching forever.
 */
export async function mediaRoutes(app: FastifyInstance, opts: { db: Database }): Promise<void> {
  const { db } = opts;
  app.get('/media/photos/:questionId', async (req, reply) => {
    const questionId = readId((req.params as { questionId: string }).questionId);
    const row =
      questionId !== null
        ? (db.prepare('SELECT photo FROM question WHERE id = ?').get(questionId) as
            | { photo: Buffer | null }
            | undefined)
        : undefined;
    if (!row || !row.photo) {
      return reply.code(404).send({
        error: { code: 'NOT_FOUND', message: 'Photo introuvable.' },
      });
    }
    return reply
      .type(sniffImageType(row.photo))
      .header('cache-control', 'no-cache')
      .send(row.photo);
  });
}

// The contract DDL has no mime column (and must stay verbatim) — sniff the
// common photo formats from their magic bytes instead.
function sniffImageType(buf: Buffer): string {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length >= 4 && buf.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]))) return 'image/png';
  if (buf.length >= 6 && buf.subarray(0, 3).toString('latin1') === 'GIF') return 'image/gif';
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('latin1') === 'RIFF' &&
    buf.subarray(8, 12).toString('latin1') === 'WEBP'
  ) {
    return 'image/webp';
  }
  return 'application/octet-stream';
}
