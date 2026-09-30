import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GARDEN_HISTORY_LIMIT,
  LEGACY_HERB_NOTES_PREFIX,
  LEGACY_KEYS,
  RECORDS,
  STORAGE_SCHEMA_VERSION,
  accountScope,
  buildBackup,
  capQueue,
  collectLegacyHerbNotes,
  isFreshWeather,
  isValidAccount,
  mergeImportedRecords,
  parseBackup,
  parseScopedKey,
  planLegacyMigration,
  scopedKey,
  trimHistory,
} from '../src/services/storageCore.js';

// Minimal localStorage stand-in so the migration can be tested without a DOM.
function fakeStorage(entries = {}) {
  const map = new Map(Object.entries(entries));
  return {
    get length() { return map.size; },
    key: (index) => [...map.keys()][index] ?? null,
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
    _map: map,
  };
}

test('account scope lowercases the email and falls back to guest', () => {
  assert.equal(accountScope({ email: 'Grower@Example.COM' }), 'grower@example.com');
  assert.equal(accountScope({ email: '   ' }), 'guest');
  assert.equal(accountScope(null), 'guest');
  assert.equal(accountScope({}), 'guest');
});

test('scoped keys partition one record across accounts', () => {
  const a = scopedKey(RECORDS.garden, 'a@example.com');
  const b = scopedKey(RECORDS.garden, 'b@example.com');
  assert.notEqual(a, b, 'two accounts must not share a garden key');
  assert.deepEqual(parseScopedKey(a), { record: 'garden', account: 'a@example.com' });
  assert.equal(parseScopedKey('no-separator'), null);
});

test('account scope rejects values that would break key parsing', () => {
  assert.equal(isValidAccount('a@b.com'), true);
  assert.equal(isValidAccount(''), false);
  assert.equal(isValidAccount('has::separator'), false);
});

test('history trimming keeps the newest entries and tolerates junk', () => {
  assert.deepEqual(trimHistory([3, 2, 1], 2), [3, 2]);
  assert.deepEqual(trimHistory(null, 5), []);
  assert.deepEqual(trimHistory([1, 2], 0), []);
  assert.deepEqual(trimHistory([1, 2], undefined), []);
});

test('sync queue is capped so it cannot grow without bound', () => {
  const items = Array.from({ length: 200 }, (_, i) => ({ id: i }));
  const capped = capQueue(items);
  assert.equal(capped.length, 50);
  assert.equal(capped[0].id, 0, 'newest entry is retained');
  assert.deepEqual(capQueue(null), []);
});

test('weather cache is rejected once it is stale', () => {
  const now = 1_000_000;
  assert.equal(isFreshWeather({ savedAt: now - 1000 }, now), true);
  assert.equal(isFreshWeather({ savedAt: now - 7 * 60 * 60 * 1000 }, now), false);
  assert.equal(isFreshWeather({ savedAt: 0 }, now), false);
  assert.equal(isFreshWeather(null, now), false);
});

test('legacy herb notes are collected out of their per-herb keys', () => {
  const storage = fakeStorage({
    [`${LEGACY_HERB_NOTES_PREFIX}aloe vera`]: 'soothing',
    [`${LEGACY_HERB_NOTES_PREFIX}mint`]: 'for tea',
    unrelated: 'ignored',
  });
  assert.deepEqual(collectLegacyHerbNotes(storage), {
    'aloe vera': 'soothing',
    mint: 'for tea',
  });
});

test('migration plans one move per legacy record and scopes it to the account', () => {
  const storage = fakeStorage({
    [LEGACY_KEYS.garden]: JSON.stringify({ gardens: [{ id: 'g1' }] }),
    [LEGACY_KEYS.gardenHistory]: JSON.stringify([{ id: 1 }]),
    [LEGACY_KEYS.scanHistory]: JSON.stringify([{ id: 2 }]),
    [`${LEGACY_HERB_NOTES_PREFIX}mint`]: 'for tea',
  });

  const moves = planLegacyMigration(storage, 'grower@example.com');
  const byRecord = Object.fromEntries(moves.map((m) => [m.record, m]));

  assert.deepEqual(
    Object.keys(byRecord).sort(),
    ['garden', 'gardenHistory', 'herbNotes', 'scanHistory']
  );
  assert.equal(byRecord.garden.key, scopedKey('garden', 'grower@example.com'));
  assert.deepEqual(byRecord.garden.value, { gardens: [{ id: 'g1' }] });
  assert.deepEqual(byRecord.herbNotes.value, { mint: 'for tea' });
  // The legacy keys that must be deleted after a verified write.
  assert.deepEqual(byRecord.garden.legacyKeys, [LEGACY_KEYS.garden]);
  assert.equal(byRecord.herbNotes.legacyPrefix, LEGACY_HERB_NOTES_PREFIX);
});

test('migration skips records that are absent and survives malformed JSON', () => {
  const clean = planLegacyMigration(fakeStorage({}), 'a@b.com');
  assert.deepEqual(clean, []);

  const broken = planLegacyMigration(fakeStorage({ [LEGACY_KEYS.garden]: '{oops' }), 'a@b.com');
  assert.equal(broken.length, 1);
  assert.equal(broken[0].value, '{oops', 'unparseable value is carried across verbatim');
});

test('weather migration is skipped when nothing is cached', () => {
  const moves = planLegacyMigration(fakeStorage({ [LEGACY_KEYS.garden]: '{}' }), 'a@b.com');
  assert.equal(moves.some((m) => m.record === RECORDS.weather), false);
});

test('backup round-trips through build and parse', () => {
  const data = { garden: { gardens: [] }, scanHistory: [{ id: 1 }] };
  const backup = buildBackup(data, { account: 'a@b.com' });
  assert.equal(backup.format, 'leafy-backup');
  assert.equal(backup.schemaVersion, STORAGE_SCHEMA_VERSION);
  assert.deepEqual(parseBackup(JSON.stringify(backup)), data);
});

test('parseBackup rejects files that are not Leafy backups', () => {
  assert.throws(() => parseBackup('not json'), /not valid JSON/);
  assert.throws(() => parseBackup('[]'), /does not contain a Leafy backup/);
  assert.throws(() => parseBackup(JSON.stringify({ format: 'other-app' })), /not a Leafy backup/);
  assert.throws(() => parseBackup(JSON.stringify({ format: 'leafy-backup' })), /missing its data section/);
});

test('importing a backup replaces the garden', () => {
  const merged = mergeImportedRecords(
    { garden: { gardens: [{ id: 'old' }] } },
    { garden: { gardens: [{ id: 'new' }] } }
  );
  assert.deepEqual(merged.garden, { gardens: [{ id: 'new' }] });
});

test('importing a backup keeps entries created since it was taken', () => {
  const merged = mergeImportedRecords(
    { scanHistory: [{ id: 2, date: '2026-02-02' }] },
    { scanHistory: [{ id: 1, date: '2026-01-01' }] }
  );
  assert.deepEqual(merged.scanHistory.map((item) => item.id), [1, 2]);
});

test('importing a backup de-duplicates history and honours the garden cap', () => {
  const many = Array.from({ length: GARDEN_HISTORY_LIMIT + 10 }, (_, i) => ({ id: i }));
  const merged = mergeImportedRecords({ gardenHistory: many }, { gardenHistory: many });
  // 30 in + 30 in, same ids, collapse to 20 unique and stop at the cap.
  assert.equal(merged.gardenHistory.length, GARDEN_HISTORY_LIMIT);
  assert.deepEqual(
    merged.gardenHistory.map((item) => item.id),
    many.slice(0, GARDEN_HISTORY_LIMIT).map((item) => item.id)
  );
});

test('importing a backup merges herb notes without dropping existing ones', () => {
  const merged = mergeImportedRecords(
    { herbNotes: { mint: 'old', basil: 'keep' } },
    { herbNotes: { mint: 'new' } }
  );
  assert.deepEqual(merged.herbNotes, { mint: 'new', basil: 'keep' });
});

test('importing a backup leaves unrelated current records untouched', () => {
  const merged = mergeImportedRecords({ weather: { savedAt: 1 } }, { garden: { gardens: [] } });
  assert.deepEqual(merged.weather, { savedAt: 1 });
  assert.deepEqual(merged.garden, { gardens: [] });
});
