/** Shapes shared by the Fastify server and the React SPA. */

/** A quiz row — columns exactly per contract.yaml `schema.quiz` (E01 contract). */
export interface Quiz {
  id: number;
  name: string;
  /** ISO-8601 UTC */
  created_at: string;
  /** ISO-8601 UTC */
  updated_at: string;
}

/** A choice of a question, in display order (contract.yaml `schema.choice`). */
export interface Choice {
  id: number;
  /** 1..4 */
  position: number;
  text: string;
  is_correct: boolean;
}

/**
 * A question as the API carries it — the photo BLOB never rides in JSON;
 * `has_photo` drives the LIVIT logo fallback (E01-REQ-13) and the photo
 * itself is served at /media/photos/{id}.
 */
export interface Question {
  id: number;
  /** 1-based, dense */
  position: number;
  text: string;
  has_photo: boolean;
  /** ISO-8601 UTC */
  created_at: string;
  choices: Choice[];
}

/** Envelope carried by every non-2xx API response (spine convention). */
export interface ErrorEnvelope {
  error: { code: string; message: string };
}

/**
 * E02 — 24 avatars from DiceBear's "Fun Emoji" set by Davis Uche (CC BY 4.0),
 * pre-rendered into the bundle at /avatars/a01.svg..a24.svg by
 * scripts/generate-avatars.ts (Hugo's pick, 2026-12-07 — attribution in
 * public/avatars/CREDITS.md and the /host footer).
 */
export const AVATAR_COUNT = 24;

/** `/avatars/a01.svg` — the bundle path of avatar `id` (1..AVATAR_COUNT). */
export const avatarUrl = (id: number): string => `/avatars/a${String(id).padStart(2, '0')}.svg`;

/** INV-5 — the identity is a UUID; the client generates v4 via crypto.randomUUID. */
export const PLAYER_UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** POST /api/join body (E02 contract api). */
export interface JoinPayload {
  player_uuid: string;
  name: string;
  avatar_id: number;
}

/** A seated participant as the API carries it (roster + join/me responses). */
export interface ParticipantView {
  game_id: number;
  name: string;
  avatar_id: number;
  ready: boolean;
}

/** The `roster` SSE event payload (E02 contract sse_events). */
export interface RosterEvent {
  players: { name: string; avatar_id: number; ready: boolean }[];
}

/** GET /api/players/me — the restore payload (E02-REQ-05, E02-REQ-10). */
export interface PlayerMe extends ParticipantView {
  game_status: string;
}

/** One question of the preload payload — `is_correct` never rides along. */
export interface PreloadQuestion {
  id: number;
  position: number;
  text: string;
  /** /media/photos/{id} when the question has a photo, else null (LIVIT logo). */
  photo_url: string | null;
  choices: { id: number; position: number; text: string }[];
}

/** GET /api/game/quiz — the lobby preload payload (E02-REQ-07). */
export interface PreloadQuiz {
  name: string;
  questions: PreloadQuestion[];
}

// ── E03 — live game protocol (epic-live-game-loop/contract.yaml) ──

/** E03-REQ-05 — the locked answer window, counted down locally by every client. */
export const QUESTION_DURATION_MS = 15_000;

/** The game row's coarse status — INV-4 keys on it (a new game only after `ended`). */
export type GameStatus = 'lobby' | 'running' | 'ended';

/** The advance step: one host keypress walks it one node forward. */
export type GamePhase = 'lobby' | 'question' | 'reveal' | 'standings' | 'podium';

/** One player's score line — standings, podium and the `game` snapshot all carry it. */
export interface ScoreRow {
  name: string;
  avatar_id: number;
  score: number;
}

/** The `game` SSE event — the full state snapshot, always first on (re)connect. */
export interface GameSnapshot {
  status: GameStatus;
  phase: GamePhase;
  /** 1-based position of the current question, null outside a question. */
  question_index: number | null;
  scores: ScoreRow[];
}

/** `question_open` — content is preloaded (INV-1); clients run the countdown locally. */
export interface QuestionOpenEvent {
  index: number;
  /** ISO-8601 UTC */
  opened_at: string;
  /** opened_at + QUESTION_DURATION_MS, persisted so a restart can judge past-due */
  reveal_at: string;
}

/** `reveal` — the single correct choice (INV-3) plus the caller's personal result. */
export interface RevealEvent {
  index: number;
  correct_choice_id: number;
  /** Personal per player connection (contract: `result?`) — absent for the host and for a missed question. */
  result?: PersonalResult;
}

/** The answering player's own outcome at the reveal (E03-REQ-12, contract `reveal.result`). */
export interface PersonalResult {
  choice_id: number;
  correct: boolean;
  points: number;
  /** Arrival rank among the question's CORRECT answers (« 1er = premier à avoir trouvé »); null when wrong. */
  position: number | null;
}

/** `answer_count` — the tick during a live question (E03-REQ-13, INV-2: it rides the open stream). */
export interface AnswerCountEvent {
  answered: number;
}

/** `standings` — the full ranking, between questions. */
export interface StandingsEvent {
  ranking: ScoreRow[];
}

/** `podium` — end of quiz; the per-phone rank keeps feeding the recap CTA (E04). */
export interface PodiumEvent {
  top3: ScoreRow[];
  /** Personal per player connection (contract: `you`) — absent for the host. */
  you?: { rank: number };
}

/** GET /api/host/game — everything the projected host screen renders. Public read. */
export interface HostGameView extends GameSnapshot {
  players: RosterEvent['players'];
  quiz: PreloadQuiz;
  /** ISO-8601 UTC, set while a question is open — the timer's source of truth. */
  reveal_at: string | null;
  /** Present only once the current question is revealed (INV-3). */
  correct_choice_id?: number;
}

/** GET /api/host/quizzes — the host setup picker (public read). */
export interface HostQuizOption {
  id: number;
  name: string;
  question_count: number;
}

/** POST /api/host/game — creation response; the token is returned only here (E03-REQ-02). */
export interface HostGameCreated {
  game_id: number;
  host_token: string;
}

/** POST /api/answers body (E03 contract post_endpoints) — the live question's one allowed call. */
export interface AnswerPayload {
  player_uuid: string;
  question_id: number;
  choice_id: number;
}

// ── E04 — player recap (epic-player-recap/contract.yaml) ──

/** One question of the recap — every question of the quiz, answered and missed alike. */
export interface RecapQuestion {
  question_id: number;
  position: number;
  text: string;
  /** /media/photos/{id} when the question has a photo, else null (LIVIT logo fallback). */
  photo_url: string | null;
  answered: boolean;
  /** The picked choice when answered, null when missed. */
  choice_id: number | null;
  /** null when missed. */
  correct: boolean | null;
  /** Arrival rank among the question's correct answers; null when missed or wrong. */
  position_rank: number | null;
  /** 0 when missed. */
  points: number;
}

/** One row of the full final standings (E04 contract) — best first. */
export interface RecapStandingRow {
  rank: number;
  name: string;
  avatar_id: number;
  score: number;
}

/** GET /api/recap?player_uuid= — the read-only recap payload (E04 contract). */
export interface RecapPayload {
  quiz: { id: number; name: string };
  /** Final rank in the game — the same value the podium push carried (E03-REQ-20). */
  rank: number;
  score: number;
  /** Every question of the quiz, in position order. */
  questions: RecapQuestion[];
  /** Everyone's final rank and score, best first (Hugo, 2026-12-07: « classement complet »). */
  standings: RecapStandingRow[];
}
