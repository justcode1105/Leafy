// src/services/storageCore.js
// Pure, dependency-free storage rules.
//
// Everything here is a plain function over plain data so the parts that
// actually matter — account scoping, the legacy localStorage migration, queue
// capping, weather freshness, and the backup format — can be unit tested with
// `node --test` without a browser or an IndexedDB implementation.
//
// The I/O wrapper lives in `gardenStorage.js`; keep this file free of
// `localforage`, `localStorage`, and React imports.

export const STORAGE_SCHEMA_VERSION = 2;
export const GUEST_ACCOUNT = 'guest';
export const BACKUP_FORMAT = 'leafy-backup';

export const SYNC_QUEUE_LIMIT = 50;
export const SCAN_HISTORY_LIMIT = 50;
export const GARDEN_HISTORY_LIMIT = 20;
export const WEATHER_MAX_AGE_MS = 6 * 60 * 60 * 1000;

export const RECORDS = {
  garden: 'garden',
  gardenHistory: 'gardenHistory',
  scanHistory: 'scanHistory',
  weather: 'weather',
  herbNotes: 'herbNotes',
  syncQueue: 'syncQueue',
};

// Keys written by versions that persisted to localStorage. They are read once
// during migration and then removed; nothing writes to them any more.
export const LEGACY_KEYS = {
  garden: 'leafy_garden',
  gardenHistory: 'leafy_garden_history',
  scanHistory: 'leafy_history',
  weather: 'leafy_weather',
  pendingSync: 'leafy_pending_sync',
};

export const LEGACY_HERB_NOTES_PREFIX = 'leafy_herb_notes_';

/**
 * Derive the storage partition for a signed-in user. Mirrors the scoping
 * already used by triviaProgress so a second account on the same device never
 * reads the first account's garden.
 */
export function accountScope(user) {
  const email = typeof user?.email === 'string' ? user.email.trim().toLowerCase() : '';
  return email || GUEST_ACCOUNT;
}

export function scopedKey(record, account = GUEST_ACCOUNT) {
  return `${record}::${account}`;
}

export function parseScopedKey(key) {
  const text = String(key ?? '');
  const separator = text.indexOf('::');
  if (separator < 0) return null;
  return { record: text.slice(0, separator), account: text.slice(separator + 2) };
}

export function isValidAccount(value) {
  const text = String(value ?? '');
  return text.length > 0 && !text.includes('::');
}

/** Keep the newest `limit` entries. Callers unshift, so the head is newest. */
export function trimHistory(items, limit) {
  if (!Array.isArray(items)) return [];
  const max = Number.isFinite(limit) ? Math.max(0, limit) : 0;
  return items.slice(0, max);
}

export function capQueue(items, limit = SYNC_QUEUE_LIMIT) {
  return trimHistory(items, limit);
}

export function isFreshWeather(entry, now = Date.now(), maxAgeMs = WEATHER_MAX_AGE_MS) {
  const savedAt = Number(entry?.savedAt);
  return Number.isFinite(savedAt) && savedAt > 0 && now - savedAt <= maxAgeMs;
}

/** Read every `leafy_herb_notes_<herb>` localStorage entry into one object. */
export function collectLegacyHerbNotes(storage, prefix = LEGACY_HERB_NOTES_PREFIX) {
  const notes = {};
  for (let index = 0; index < storage.length; index += 1) {
    const key = storage.key(index);
    if (typeof key !== 'string' || !key.startsWith(prefix)) continue;
    const value = storage.getItem(key);
    if (value != null) notes[key.slice(prefix.length)] = value;
  }
  return notes;
}


/**
 * Describe how to move whatever this device still has in localStorage into
 * IndexedDB. Pure: it only reads the passed storage-like object and returns
 * the work to do. `legacyPrefix` marks a group of keys to delete wholesale.
 */
export function planLegacyMigration(storage, account = GUEST_ACCOUNT) {
  const moves = [];
  if (!storage) return moves;

  const take = (record, legacyKey) => {
    const raw = storage.getItem(legacyKey);
    if (raw == null) return;
    let value;
    try {
      value = JSON.parse(raw);
    } catch {
      value = raw;
    }
    if (value == null) return;
    moves.push({ record, key: scopedKey(record, account), value, legacyKeys: [legacyKey] });
  };

  take(RECORDS.garden, LEGACY_KEYS.garden);
  take(RECORDS.gardenHistory, LEGACY_KEYS.gardenHistory);
  take(RECORDS.scanHistory, LEGACY_KEYS.scanHistory);
  take(RECORDS.weather, LEGACY_KEYS.weather);

  const notes = collectLegacyHerbNotes(storage);
  if (Object.keys(notes).length > 0) {
    moves.push({
      record: RECORDS.herbNotes,
      key: scopedKey(RECORDS.herbNotes, account),
      value: notes,
      legacyPrefix: LEGACY_HERB_NOTES_PREFIX,
    });
  }

  return moves;
}

export function buildBackup(data, meta = {}) {
  return {
    format: BACKUP_FORMAT,
    schemaVersion: STORAGE_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    ...meta,
    data: data && typeof data === 'object' ? data : {},
  };
}

/** Validate a backup file. Throws a user-presentable message on bad input. */
export function parseBackup(raw) {
  let parsed;
  try {
    parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
  } catch {
    throw new Error('The selected backup file is not valid JSON.');
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('The selected backup file does not contain a Leafy backup.');
  }
  if (parsed.format && parsed.format !== BACKUP_FORMAT) {
    throw new Error('That file is not a Leafy backup.');
  }
  if (!parsed.data || typeof parsed.data !== 'object' || Array.isArray(parsed.data)) {
    throw new Error('The backup file is missing its data section.');
  }
  return parsed.data;
}

/**
 * Decide what an import should write. The garden is replaced outright; history
 * records are merged so importing an older backup cannot silently drop
 * entries created since the backup was taken.
 */
export function mergeImportedRecords(current, incoming) {
  const result = { ...(current || {}) };
  for (const [record, value] of Object.entries(incoming || {})) {
    if (value == null) continue;

    if (Array.isArray(value) && Array.isArray(result[record])) {
      const limit = record === 'gardenHistory' ? GARDEN_HISTORY_LIMIT : SCAN_HISTORY_LIMIT;
      const seen = new Set();
      result[record] = [...value, ...result[record]].filter((item) => {
        const id = item?.id ?? item?.date ?? JSON.stringify(item);
        if (seen.has(id)) return false;
        seen.add(id);
        return true;
      }).slice(0, limit);
      continue;
    }

    if (record === 'herbNotes' && value && typeof value === 'object') {
      result[record] = { ...result[record], ...value };
      continue;
    }

    result[record] = value;
  }
  return result;
}
