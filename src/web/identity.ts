import { PLAYER_UUID_RE } from '../shared/types.ts';

const UUID_KEY = 'livit:player-uuid';

/**
 * INV-5 — the device's player identity: a UUIDv4 in localStorage, stored on
 * first load and reused after reload. A corrupted stored value regenerates so
 * one bad entry cannot brick the join.
 */
export function getOrCreatePlayerUuid(storage: Pick<Storage, 'getItem' | 'setItem'>): string {
  const stored = storage.getItem(UUID_KEY);
  if (stored && PLAYER_UUID_RE.test(stored)) return stored;
  const uuid = crypto.randomUUID();
  try {
    storage.setItem(UUID_KEY, uuid);
  } catch {
    // Private-mode quota quirks must not brick the join: degrade to a
    // session-scoped uuid (identity lost on reload — acceptable fallback).
  }
  return uuid;
}
