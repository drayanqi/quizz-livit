import type { ErrorEnvelope } from '../shared/types.ts';

/** Fetch helper: throws nothing, returns the JSON error envelope on failure. */
export async function api<T>(input: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(input, {
      // JSON only — a FormData body (photo upload) sets its own multipart header.
      headers: typeof init?.body === 'string' ? { 'content-type': 'application/json' } : undefined,
      ...init,
    });
  } catch {
    // A network failure must stay French on player screens (INV-6), never the
    // browser's native « Failed to fetch ».
    throw new Error('Impossible de joindre le serveur. Réessaie !');
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as ErrorEnvelope | null;
    const err = new Error(body?.error.message ?? 'Erreur inattendue.');
    // The envelope code rides along — callers branch on it, not on the message.
    (err as Error & { code?: string }).code = body?.error.code;
    throw err;
  }
  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}
