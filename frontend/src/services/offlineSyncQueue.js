import { RECORDS, capQueue } from './storageCore';
import { loadRecord, saveRecord } from './gardenStorage';

/**
 * Pending offline mutations, now stored in IndexedDB alongside the rest of the
 * durable records.
 *
 * Two things changed here. The queue is partitioned per account like every
 * other record, so one user's pending writes cannot be replayed as another's.
 * And `flushSyncQueue` actually dispatches: the previous version just rewrote
 * the array and handed it back, so the queue only ever grew.
 */

export async function readSyncQueue() {
  const queue = await loadRecord(RECORDS.syncQueue);
  return Array.isArray(queue) ? queue : [];
}

export async function writeSyncQueue(items) {
  const next = capQueue(Array.isArray(items) ? items : []);
  return saveRecord(RECORDS.syncQueue, next);
}

function createQueueItem(item) {
  return {
    id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
    queuedAt: new Date().toISOString(),
    attempts: 0,
    ...item,
  };
}

export async function enqueueSyncItem(item) {
  const queue = await readSyncQueue();
  const nextItem = createQueueItem(item);
  await writeSyncQueue([nextItem, ...queue]);
  return nextItem;
}

/** Drop queue items once they succeed, bounded back to the cap. */
export async function discardSyncItems(ids) {
  const drop = new Set(ids);
  const queue = await readSyncQueue();
  await writeSyncQueue(queue.filter((item) => !drop.has(item.id)));
  return queue.length - queue.filter((item) => !drop.has(item.id)).length;
}

export async function clearSyncQueue() {
  return saveRecord(RECORDS.syncQueue, []);
}

/**
 * Replay queued mutations through `send`, oldest first, and keep only what
 * still needs another attempt.
 *
 * `send` resolves truthy when the item is done, or false/throws to leave it
 * queued. Items that fail are kept with their attempt count so a permanently
 * broken entry can be recognised rather than retried forever, and the write is
 * only made once at the end so a crash mid-flush cannot lose the whole queue.
 */
export async function flushSyncQueue(send) {
  const queue = await readSyncQueue();
  if (!queue.length) return { sent: 0, remaining: 0 };

  const oldestFirst = [...queue].reverse();
  const completed = [];
  const remaining = [];

  for (const item of oldestFirst) {
    try {
      const result = await send(item);
      if (result === false) {
        remaining.push({ ...item, attempts: (item.attempts || 0) + 1 });
        continue;
      }
      completed.push(item.id);
    } catch (error) {
      console.warn(`Queued sync "${item.type}" failed; it will be retried.`, error);
      remaining.push({ ...item, attempts: (item.attempts || 0) + 1 });
    }
  }

  // Re-enqueue convention is newest-first, so flip the replayed order back
  // before writing, otherwise the queue would slowly invert across flushes.
  await writeSyncQueue(remaining.reverse());

  return { sent: completed.length, remaining: remaining.length };
}

