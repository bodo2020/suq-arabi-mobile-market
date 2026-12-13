/**
 * One toast per notification. Realtime and a foreground push can both announce the same
 * notification a moment apart; whichever claims its id first shows the toast, the other stays quiet.
 * Pure (no imports) so `scripts/test-notifications-v4.mjs` can run it under node.
 */
export type ToastDedupe = {
  /** true the first time an id is seen within the window, false after that. Empty ids are always allowed. */
  claim: (id: string | null | undefined, now?: number) => boolean;
};

export function createToastDedupe(ttlMs = 60_000, maxEntries = 200): ToastDedupe {
  const seen = new Map<string, number>();
  return {
    claim(id, now = Date.now()) {
      if (!id) return true;
      for (const [key, at] of seen) {
        if (now - at > ttlMs) seen.delete(key);
      }
      const previous = seen.get(id);
      if (previous !== undefined && now - previous <= ttlMs) return false;
      seen.set(id, now);
      if (seen.size > maxEntries) {
        const oldest = seen.keys().next().value;
        if (oldest !== undefined) seen.delete(oldest);
      }
      return true;
    },
  };
}
