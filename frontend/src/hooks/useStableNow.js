import { useState, useEffect, useRef } from 'react';

/**
 * Return a timestamp that is stable for the lifetime of a mount.
 *
 * Calling `Date.now()` directly in a component body is impure: the value
 * changes on every re-render, so derived growth/watering figures can drift
 * between renders of the same view. This reads the clock once on mount and
 * then advances it on an interval so long-lived screens stay current.
 */
export function useStableNow(intervalMs = 60000) {
  const [now, setNow] = useState(() => Date.now());
  const latestRef = useRef(now);

  useEffect(() => {
    latestRef.current = Date.now();
    const timer = setInterval(() => {
      const next = Date.now();
      if (next !== latestRef.current) {
        latestRef.current = next;
        setNow(next);
      }
    }, intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);

  return now;
}

/**
 * Create a unique id for records created in event handlers.
 *
 * Random ids avoid the millisecond-collision problem of `Date.now()` when a
 * user records two harvests in quick succession.
 */
export function createRecordId() {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return `id-${Math.random().toString(36).slice(2, 10)}-${globalThis.performance?.now?.() ?? 0}`;
}