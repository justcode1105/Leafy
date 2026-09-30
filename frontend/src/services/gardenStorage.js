import localforage from 'localforage';
import {
  GARDEN_HISTORY_LIMIT,
  LEGACY_HERB_NOTES_PREFIX,
  LEGACY_KEYS,
  RECORDS,
  SCAN_HISTORY_LIMIT,
  STORAGE_SCHEMA_VERSION,
  accountScope,
  buildBackup,
  isFreshWeather,
  mergeImportedRecords,
  parseBackup,
  planLegacyMigration,
  scopedKey,
  trimHistory,
} from './storageCore';

// Two stores instead of one: `data` holds small JSON records, `photos` holds
// base64 images. Splitting them keeps photo blobs out of the same keyspace as
// the records we read on every screen.
const dataStore = localforage.createInstance({
  name: 'Leafy',
  storeName: 'leafy_garden_data',
  description: 'Leafy durable records, partitioned per account.',
});

const photoStore = localforage.createInstance({
  name: 'Leafy',
  storeName: 'leafy_photos',
  description: 'Leafy plant photos, partitioned per account.',
});

// Where pre-migration photos lived, so they can be swept into photoStore.
const legacyPhotoStore = localforage.createInstance({
  name: 'Leafy',
  storeName: 'leafy_store',
  description: 'Legacy Leafy store.',
});

const META_KEY = 'meta::schema';

/**
 * The account partition for reads and writes. Resolved on every call rather
 * than cached, so signing in or out re-scopes storage immediately instead of
 * leaking the previous account's garden to the next one.
 */
export function currentAccount() {
  try {
    return accountScope(JSON.parse(localStorage.getItem('leafy_google_user') || 'null'));
  } catch {
    return accountScope(null);
  }
}

function removeLocalKeys(keys) {
  try {
    keys.forEach((key) => localStorage.removeItem(key));
  } catch {
    // Ignore unavailable browser storage; the migration is best effort.
  }
}

export async function loadRecord(record, account = currentAccount()) {
  try {
    return await dataStore.getItem(scopedKey(record, account));
  } catch (error) {
    console.warn(`Leafy could not read "${record}" from IndexedDB`, error);
    return null;
  }
}

export async function saveRecord(record, value, account = currentAccount()) {
  if (value == null) return false;
  try {
    await dataStore.setItem(scopedKey(record, account), value);
    return true;
  } catch (error) {
    console.warn(`Leafy could not save "${record}" to IndexedDB`, error);
    return false;
  }
}

// ---------------------------------------------------------------- migration

let migrationPromise;

/**
 * Move anything still sitting in localStorage into IndexedDB.
 *
 * Each record is written and then read back before its legacy key is deleted,
 * so a failed write can never destroy the only copy of a user's garden. Legacy
 * values are only adopted when the account has no value yet, which makes a
 * re-run a no-op instead of clobbering newer data.
 */
export function migrateLegacyStorage() {
  if (!migrationPromise) {
    migrationPromise = runMigration().catch((error) => {
      console.warn('Leafy storage migration failed; local data was left untouched.', error);
      migrationPromise = undefined;
    });
  }
  return migrationPromise;
}

async function runMigration() {
  const meta = await dataStore.getItem(META_KEY);
  if (meta?.schemaVersion === STORAGE_SCHEMA_VERSION) return;

  const account = currentAccount();
  const moves = planLegacyMigration(localStorage, account);

  for (const move of moves) {
    const existing = await dataStore.getItem(move.key);
    if (existing == null) {
      await dataStore.setItem(move.key, move.value);
      const verified = await dataStore.getItem(move.key);
      if (verified == null) continue; // Keep the legacy key; try again next launch.
    }
    if (move.legacyKeys) removeLocalKeys(move.legacyKeys);
  }

  await migrateLegacyPhotos();
  removeLocalKeys([LEGACY_KEYS.pendingSync]);

  await dataStore.setItem(META_KEY, {
    schemaVersion: STORAGE_SCHEMA_VERSION,
    migratedAccount: account,
    migratedAt: new Date().toISOString(),
  });
}

/** Copy `photo_*` blobs out of the old single-store keyspace. */
async function migrateLegacyPhotos() {
  const account = currentAccount();
  let keys;
  try {
    keys = await legacyPhotoStore.keys();
  } catch {
    return;
  }

  for (const key of keys) {
    if (typeof key !== 'string' || !key.startsWith('photo_')) continue;
    const target = scopedKey(key, account);
    if ((await photoStore.getItem(target)) != null) continue;
    const value = await legacyPhotoStore.getItem(key);
    if (value == null) continue;
    await photoStore.setItem(target, value);
    await legacyPhotoStore.removeItem(key);
  }
}

// ------------------------------------------------------------------ records

export const loadGardenState = (account) => loadRecord(RECORDS.garden, account);
export const saveGardenState = (state, account) => saveRecord(RECORDS.garden, state, account);

export async function loadGardenHistory(account) {
  return (await loadRecord(RECORDS.gardenHistory, account)) || [];
}

export async function saveGardenHistory(history, account) {
  return saveRecord(RECORDS.gardenHistory, trimHistory(history, GARDEN_HISTORY_LIMIT), account);
}

export async function loadScanHistory(account) {
  return (await loadRecord(RECORDS.scanHistory, account)) || [];
}

export async function saveScanHistory(history, account) {
  return saveRecord(RECORDS.scanHistory, trimHistory(history, SCAN_HISTORY_LIMIT), account);
}

/** Returns a still-fresh cached forecast, or null once it has gone stale. */
export async function loadWeather(account, maxAgeMs) {
  const cached = await loadRecord(RECORDS.weather, account);
  if (!cached) return null;
  if (!isFreshWeather(cached, Date.now(), maxAgeMs)) {
    await clearRecord(RECORDS.weather, account);
    return null;
  }
  return cached;
}

export const saveWeather = (entry, account) => saveRecord(RECORDS.weather, entry, account);

export async function loadHerbNote(herbName, account) {
  const notes = (await loadRecord(RECORDS.herbNotes, account)) || {};
  return notes[herbName] ?? '';
}

export async function saveHerbNote(herbName, text, account) {
  const key = account ?? currentAccount();
  const notes = (await loadRecord(RECORDS.herbNotes, key)) || {};
  if (text) notes[herbName] = text;
  else delete notes[herbName];
  return saveRecord(RECORDS.herbNotes, notes, key);
}

export async function clearRecord(record, account = currentAccount()) {
  try {
    await dataStore.removeItem(scopedKey(record, account));
    return true;
  } catch (error) {
    console.warn(`Leafy could not clear "${record}"`, error);
    return false;
  }
}

// ------------------------------------------------------------------- photos

const photoKey = (id, account) => scopedKey(id, account);

export async function savePlantPhoto(photoId, photoData, account) {
  try {
    await photoStore.setItem(photoKey(photoId, account ?? currentAccount()), photoData);
    return true;
  } catch (error) {
    console.warn('Leafy could not save the plant photo', error);
    return false;
  }
}

export async function loadPlantPhoto(photoId, account) {
  try {
    return await photoStore.getItem(photoKey(photoId, account ?? currentAccount()));
  } catch (error) {
    console.warn('Leafy could not load the plant photo', error);
    return null;
  }
}

// ------------------------------------------------------------------- backup

/** Collect every record for an account into a portable backup object. */
export async function collectRecords(account = currentAccount()) {
  const entries = await Promise.all(
    Object.values(RECORDS).map(async (record) => [record, await loadRecord(record, account)])
  );
  return Object.fromEntries(entries.filter(([, value]) => value != null));
}

export async function exportBackup(account = currentAccount()) {
  await migrateLegacyStorage();
  return buildBackup(await collectRecords(account), { account });
}

/**
 * Restore a backup. Parsing and merging are delegated to the pure helpers in
 * storageCore so the rules are covered by tests without a browser.
 */
export async function importBackup(raw, account = currentAccount()) {
  const incoming = parseBackup(raw);
  const current = await collectRecords(account);
  const merged = mergeImportedRecords(current, incoming);

  for (const [record, value] of Object.entries(merged)) {
    if (value == null) continue;
    await saveRecord(record, value, account);
  }
  return Object.keys(merged).length;
}

export function backupToJson(backup) {
  return JSON.stringify(backup, null, 2);
}

/** Wipe this account's records and photos. Preferences are left alone. */
export async function clearAllData(account = currentAccount()) {
  const records = Object.values(RECORDS);
  await Promise.all(records.map((record) => clearRecord(record, account)));

  try {
    const prefix = `${account}::`;
    const photoKeys = await photoStore.keys();
    for (const key of photoKeys) {
      if (key.startsWith(prefix)) await photoStore.removeItem(key);
    }
  } catch (error) {
    console.warn('Leafy could not clear stored photos', error);
  }

  removeLocalKeys([
    LEGACY_KEYS.garden,
    LEGACY_KEYS.gardenHistory,
    LEGACY_KEYS.scanHistory,
    LEGACY_KEYS.weather,
    LEGACY_KEYS.pendingSync,
  ]);
  removeLocalKeys(scanLocalKeys(LEGACY_HERB_NOTES_PREFIX));
  return true;
}

function scanLocalKeys(prefix) {
  try {
    const keys = [];
    for (let index = 0; index < localStorage.length; index += 1) {
      const key = localStorage.key(index);
      if (typeof key === 'string' && key.startsWith(prefix)) keys.push(key);
    }
    return keys;
  } catch {
    return [];
  }
}

// -------------------------------------------------------------- persistence

/**
 * Ask the browser to exempt Leafy from automatic storage eviction. Without
 * this, IndexedDB is best-effort and a device low on space can silently drop a
 * user's garden. Safe to call repeatedly; resolves to the current grant.
 */
export async function requestPersistentStorage() {
  if (typeof navigator === 'undefined' || !navigator.storage?.persist) return false;
  try {
    if (await navigator.storage.persisted?.()) return true;
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}

/** Rough usage figures for the Settings screen. */
export async function getStorageEstimate() {
  if (typeof navigator === 'undefined' || !navigator.storage?.estimate) return null;
  try {
    const { usage = 0, quota = 0 } = await navigator.storage.estimate();
    return { usage, quota, persistent: (await navigator.storage.persisted?.()) || false };
  } catch {
    return null;
  }
}

