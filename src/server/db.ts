import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Opens the SQLite database (WAL mode, AD-4) and applies the schema as plain
 * SQL at startup — no migration tool (spine: Structural seed).
 * Columns exactly per the contracts: E01 (quiz/question/choice) and E02
 * (game/participant, epic-player-join/contract.yaml).
 */
export function openDb(dataDir: string): Database.Database {
  mkdirSync(dataDir, { recursive: true });
  const db = new Database(join(dataDir, 'quizz.db'));
  db.pragma('journal_mode = WAL');
  // FULL: every commit fsyncs. Write load is 40 answers per 15 s — trivial —
  // and a container recreate (SIGKILL) must never lose committed content.
  db.pragma('synchronous = FULL');
  // Two processes can legitimately share the volume for a moment (a backup,
  // a mis-timed deploy) — wait out the lock instead of erroring the answer.
  db.pragma('busy_timeout = 5000');
  db.pragma('foreign_keys = ON');
  db.exec(`
    CREATE TABLE IF NOT EXISTS quiz (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS question (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      quiz_id INTEGER NOT NULL REFERENCES quiz(id) ON DELETE CASCADE,
      position INTEGER NOT NULL,
      text TEXT NOT NULL,
      photo BLOB,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS choice (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      question_id INTEGER NOT NULL REFERENCES question(id) ON DELETE CASCADE,
      position INTEGER NOT NULL,
      text TEXT NOT NULL,
      is_correct INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS session (
      sid TEXT PRIMARY KEY,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS game (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      quiz_id INTEGER NOT NULL REFERENCES quiz(id),
      status TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS participant (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      game_id INTEGER NOT NULL REFERENCES game(id) ON DELETE CASCADE,
      player_uuid TEXT NOT NULL,
      name TEXT NOT NULL,
      avatar_id INTEGER NOT NULL,
      ready INTEGER NOT NULL DEFAULT 0,
      joined_at TEXT NOT NULL,
      UNIQUE (game_id, player_uuid)
    );
    CREATE TABLE IF NOT EXISTS answer (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      game_id INTEGER NOT NULL REFERENCES game(id),
      question_id INTEGER NOT NULL REFERENCES question(id),
      participant_id INTEGER NOT NULL REFERENCES participant(id),
      choice_id INTEGER NOT NULL REFERENCES choice(id),
      answered_at TEXT NOT NULL,
      remaining_ms INTEGER NOT NULL,
      points INTEGER NOT NULL,
      position INTEGER NOT NULL
    );
  `);
  // E03 additions (epic-live-game-loop/contract.yaml) — applied by ALTER so a
  // database created by E02 keeps its data. `phase` is the advance step of the
  // state machine; opened/reveal timestamps persist the 15 s window (AD-4).
  // (The retired host_token column simply stays in older databases.)
  const gameColumns = new Set(
    (db.pragma('table_info(game)') as { name: string }[]).map((c) => c.name),
  );
  for (const [column, ddl] of Object.entries({
    phase: "TEXT NOT NULL DEFAULT 'lobby'",
    current_question_id: 'INTEGER REFERENCES question(id)',
    question_opened_at: 'TEXT',
    question_reveal_at: 'TEXT',
  })) {
    if (!gameColumns.has(column)) db.exec(`ALTER TABLE game ADD COLUMN ${column} ${ddl}`);
  }
  return db;
}
