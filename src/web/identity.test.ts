import test from 'node:test';
import assert from 'node:assert/strict';
import { getOrCreatePlayerUuid } from './identity.ts';

// A UUIDv4: version nibble `4`, variant nibble in [89ab] (INV-5).
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** A Storage stand-in backed by a Map — the test fakes localStorage. */
function fakeStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
    map,
  };
}

test('first load stores a UUIDv4 and reloads reuse it (E02-REQ-02, INV-5)', () => {
  const storage = fakeStorage();
  const first = getOrCreatePlayerUuid(storage);
  assert.match(first, UUID_V4, 'the identity must be a UUIDv4');
  assert.equal(storage.map.get('livit:player-uuid'), first, 'it must be persisted at once');
  // A reload creates a fresh component but the same localStorage: same id.
  assert.equal(getOrCreatePlayerUuid(storage), first);
});

test('a corrupted stored value regenerates instead of bricking the join (E02-REQ-02)', () => {
  const storage = fakeStorage();
  storage.setItem('livit:player-uuid', 'pas-un-uuid');
  const id = getOrCreatePlayerUuid(storage);
  assert.match(id, UUID_V4);
  assert.equal(getOrCreatePlayerUuid(storage), id, 'the regenerated id is the new identity');
});
