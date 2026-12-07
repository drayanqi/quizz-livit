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
 * E02 — exactly 12 locally authored cartoonish avatars (license-clean by
 * construction), served from the SPA bundle at /avatars/a01.svg..a12.svg.
 */
export const AVATAR_COUNT = 12;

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
