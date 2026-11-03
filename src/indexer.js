import { nextWindow, isRangeError, advanceCursor, createBudget } from './plan.js';
import { decodeLog } from './abi.js';

/**
 * One cron run. All side effects are injected so it can be tested without a network or D1.
 *
 * deps.rpc.call(method, params) -> result
 * deps.store: getCursor() -> number|null, saveBatch(rows, toBlock), writeHeartbeat(hb)
 * deps.eventIndex: Map(topic0 -> abi fragment), deps.topics: topic0[] to filter on
 */
export async function runOnce(deps) {
  const { rpc, store, eventIndex, topics, address, startBlock, now = Date.now } = deps;
  const windowBlocks = deps.windowBlocks ?? 500;
  const confirmations = deps.confirmations ?? 2;
  const budget = deps.budget ?? createBudget(deps.budgetMs ?? 25000, now);
  const hb = {
    started_at: now(), duration_ms: 0, from_block: null, to_block: null, head: null, lag: null,
    events: 0, windows: 0, retries: 0, ok: 1, stop_reason: 'caught_up', error: null,
  };
  let cursor = null;
  try {
    const head = parseInt(await rpc.call('eth_blockNumber', []), 16);
    hb.head = head;
    const stored = await store.getCursor();
    cursor = stored ?? startBlock - 1;
    const safeHead = head - confirmations;
    hb.from_block = cursor + 1;

    let size = windowBlocks;
    let w;
    while ((w = nextWindow(cursor + 1, safeHead, size))) {
      if (budget.expired(1500)) {
        hb.stop_reason = 'budget';
        break;
      }
      let logs;
      try {
        logs = await rpc.call('eth_getLogs', [
          { address, fromBlock: '0x' + w.from.toString(16), toBlock: '0x' + w.to.toString(16), topics: [topics] },
        ]);
      } catch (err) {
        if (isRangeError(err.message) && size > 1) {
          size = Math.max(1, Math.floor(size / 2)); // node says the window is too big; shrink and retry
          continue;
        }
        throw err;
      }
      const rows = [];
      for (const log of logs) {
        let decoded = null;
        let decodeError = null;
        try {
          decoded = decodeLog(log, eventIndex);
        } catch (e) {
          decodeError = String(e.message);
        }
        rows.push({
          block_number: parseInt(log.blockNumber, 16),
          block_hash: log.blockHash,
          tx_hash: log.transactionHash,
          log_index: parseInt(log.logIndex, 16),
          address: log.address,
          event_name: decoded ? decoded.name : decodeError ? 'DecodeError' : 'Unknown',
          topic0: log.topics[0],
          topics: JSON.stringify(log.topics),
          data: log.data,
          args: JSON.stringify(decoded ? decoded.args : { _error: decodeError }),
          decoded,
        });
      }
      // Cursor moves only after the batch is durably written.
      await store.saveBatch(rows, w.to);
      cursor = advanceCursor(cursor, w.to);
      hb.events += rows.length;
      hb.windows++;
      hb.to_block = cursor;
      if (size < windowBlocks) size = Math.min(windowBlocks, size * 2);
    }
    if (hb.stop_reason === 'caught_up' && cursor < safeHead) hb.stop_reason = 'budget';
    hb.lag = Math.max(0, head - cursor);
  } catch (err) {
    hb.ok = 0;
    hb.stop_reason = 'error';
    hb.error = String(err && err.message).slice(0, 300);
    if (hb.head !== null && cursor !== null) hb.lag = Math.max(0, hb.head - cursor);
  } finally {
    hb.duration_ms = now() - hb.started_at;
    hb.retries = rpc.retries ? rpc.retries() : 0;
    try {
      await store.writeHeartbeat(hb); // exactly one row per run, never per block
    } catch (_) {
      /* heartbeat failure must not mask the run result */
    }
  }
  return hb;
}
