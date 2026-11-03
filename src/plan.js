// Pure helpers: window planning, backoff, time budget, cursor math.

/** Next scan window starting at `from`, capped by `size` and never past `head`. null if nothing to scan. */
export function nextWindow(from, head, size) {
  if (!(size >= 1) || from > head) return null;
  return { from, to: Math.min(from + size - 1, head) };
}

/** All windows covering [from, head] (used by tests and dry runs). */
export function planWindows(from, head, size) {
  const out = [];
  let w;
  for (let cur = from; (w = nextWindow(cur, head, size)); cur = w.to + 1) out.push(w);
  return out;
}

export const isConcurrentError = (m) => /too many concurrent/i.test(String(m));
export const isRetryable = (m) =>
  /too many concurrent|concurrent log quer|rate limit|\b429\b|timeout|timed out|temporar|try again|ECONN|fetch failed|HTTP 50[234]/i.test(String(m));
export const isRangeError = (m) =>
  /range|too many results|exceed|response size|more than/i.test(String(m)) && !isConcurrentError(m);

/**
 * Exponential backoff with equal jitter: delay in [ceil/2, ceil], ceil = min(cap, base * 2^attempt).
 * Concurrent-query errors use a 4x base because the node needs real breathing room.
 * @param {number} attempt 0-based
 */
export function backoffDelay(attempt, { base = 400, cap = 8000, rand = Math.random, concurrent = false } = {}) {
  const b = concurrent ? base * 4 : base;
  const ceil = Math.min(cap, b * 2 ** attempt);
  return Math.floor(ceil / 2 + rand() * (ceil / 2));
}

/** Hard wall-clock budget. */
export function createBudget(totalMs, now = Date.now) {
  const start = now();
  return {
    elapsed: () => now() - start,
    remaining: () => Math.max(0, totalMs - (now() - start)),
    expired: (reserveMs = 0) => now() - start >= totalMs - reserveMs,
  };
}

/** Cursor can only move forward. */
export const advanceCursor = (current, candidate) =>
  Number.isFinite(candidate) && candidate > current ? candidate : current;
