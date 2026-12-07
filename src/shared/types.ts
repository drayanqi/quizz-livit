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

/** Envelope carried by every non-2xx API response (spine convention). */
export interface ErrorEnvelope {
  error: { code: string; message: string };
}
