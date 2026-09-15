export const readSyncQueue = () => {
  try {
    const queue = JSON.parse(localStorage.getItem('leafy_pending_sync') || '[]');
    return Array.isArray(queue) ? queue : [];
  } catch {
    return [];
  }
};

export const writeSyncQueue = (items) => {
  try {
    localStorage.setItem('leafy_pending_sync', JSON.stringify(items));
    return true;
  } catch {
    return false;
  }
};

export const enqueueSyncItem = (item) => {
  const queue = readSyncQueue();
  const nextItem = {
    id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
    timestamp: new Date().toISOString(),
    ...item,
  };

  const updated = [...queue, nextItem];
  writeSyncQueue(updated);
  return nextItem;
};

export const flushSyncQueue = () => {
  const queue = readSyncQueue();
  if (!queue.length) return [];

  const remaining = queue.filter((item) => item.retryable !== false);
  writeSyncQueue(remaining);
  return remaining;
};
