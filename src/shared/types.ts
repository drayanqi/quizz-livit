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
