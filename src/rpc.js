import { backoffDelay, isRetryable, isConcurrentError } from './plan.js';

/**
 * JSON-RPC client with endpoint rotation, backoff + jitter, and budget awareness.
 * Quai: the RPC rejects lowercase addresses, so pass checksummed addresses in params.
 */
export function createRpc({
  urls,
  fetchImpl = fetch,
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
  rand = Math.random,
  budget,
  maxRetries = 5,
  onRetry = () => {},
}) {
  let id = 0;
  let urlIdx = 0;
  let retries = 0;
  async function call(method, params = []) {
    let lastErr;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        const res = await fetchImpl(urls[urlIdx % urls.length], {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const body = await res.json();
        if (body.error) throw new Error(body.error.message || 'rpc error');
        return body.result;
      } catch (err) {
        lastErr = err;
        const msg = String(err && err.message);
        if (!isRetryable(msg) || attempt === maxRetries) break;
        const delay = backoffDelay(attempt, { rand, concurrent: isConcurrentError(msg) });
        if (budget && delay >= budget.remaining()) break; // no time to wait; resume next cron
        retries++;
        onRetry({ attempt, delay, msg });
        urlIdx++; // rotate to the next endpoint, if any
        await sleep(delay);
      }
    }
    throw lastErr;
  }
  return { call, retries: () => retries };
}
