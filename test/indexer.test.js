import test from 'node:test';
import assert from 'node:assert/strict';
import { runOnce } from '../src/indexer.js';
import { createRpc } from '../src/rpc.js';
import { buildEventIndex, eventTopic } from '../src/abi.js';

const abi = [{ type: 'event', name: 'Transfer', inputs: [
  { name: 'from', type: 'address', indexed: true },
  { name: 'to', type: 'address', indexed: true },
  { name: 'value', type: 'uint256', indexed: false },
] }];
const eventIndex = buildEventIndex(abi);
const topics = [...eventIndex.keys()];
const pad = (h) => h.replace(/^0x/, '').padStart(64, '0');

function fakeStore(initial = null) {
  const s = { cursor: initial, saved: [], beats: [] };
  s.getCursor = async () => s.cursor;
  s.saveBatch = async (rows, to) => { s.saved.push({ rows, to }); s.cursor = Math.max(s.cursor ?? 0, to); };
  s.writeHeartbeat = async (h) => { s.beats.push(h); };
  return s;
}
function fakeRpc(head, onLogs) {
  return {
    retries: () => 0,
    async call(method, params) {
      if (method === 'eth_blockNumber') return '0x' + head.toString(16);
      return onLogs(parseInt(params[0].fromBlock, 16), parseInt(params[0].toBlock, 16));
    },
  };
}
const base = { eventIndex, topics, address: '0x00', startBlock: 1, confirmations: 0 };

test('scans in bounded windows, advances cursor, one heartbeat per run', async () => {
  const store = fakeStore();
  const ranges = [];
  const rpc = fakeRpc(1200, (f, t) => { ranges.push([f, t]); return []; });
  const hb = await runOnce({ ...base, rpc, store, windowBlocks: 500 });
  assert.deepEqual(ranges, [[1, 500], [501, 1000], [1001, 1200]]);
  assert.equal(store.cursor, 1200);
  assert.equal(store.beats.length, 1);
  assert.equal(hb.stop_reason, 'caught_up');
  assert.equal(hb.lag, 0);
});

test('failed window does not advance the cursor and is recorded', async () => {
  const store = fakeStore(99);
  const rpc = fakeRpc(1000, () => { throw new Error('execution reverted'); });
  const hb = await runOnce({ ...base, rpc, store });
  assert.equal(store.cursor, 99);
  assert.equal(store.saved.length, 0);
  assert.equal(hb.ok, 0);
  assert.equal(store.beats.length, 1);
});

test('stops at the time budget and resumes from the cursor next run', async () => {
  let t = 0;
  const now = () => t;
  const store = fakeStore();
  const rpc = fakeRpc(5000, () => { t += 10000; return []; }); // each window "takes" 10 s
  const hb = await runOnce({ ...base, rpc, store, windowBlocks: 500, budgetMs: 25000, now });
  assert.equal(hb.stop_reason, 'budget');
  assert.equal(hb.windows, 3); // 10s, 20s, 30s -> third completes then budget is spent
  assert.equal(store.cursor, 1500);
  const rpc2 = fakeRpc(5000, () => []);
  await runOnce({ ...base, rpc: rpc2, store, windowBlocks: 500 });
  assert.equal(store.cursor, 5000);
  assert.equal(store.beats.length, 2);
});

test('cursor is never lowered, even if head is behind it', async () => {
  const store = fakeStore(2000);
  const rpc = fakeRpc(1000, () => []);
  const hb = await runOnce({ ...base, rpc, store });
  assert.equal(store.cursor, 2000);
  assert.equal(hb.windows, 0);
});

test('range errors shrink the window and retry the same blocks', async () => {
  const store = fakeStore();
  const ranges = [];
  const rpc = fakeRpc(400, (f, t) => {
    ranges.push([f, t]);
    if (t - f + 1 > 100) throw new Error('block range too large');
    return [];
  });
  await runOnce({ ...base, rpc, store, windowBlocks: 400 });
  assert.equal(store.cursor, 400);
  assert.deepEqual(ranges.slice(0, 3), [[1, 400], [1, 200], [1, 100]]);
});

test('decodes and stores events; bad logs become DecodeError rows without blocking', async () => {
  const store = fakeStore();
  const good = { blockNumber: '0xa', blockHash: '0x1', transactionHash: '0xaa', logIndex: '0x0', address: '0x00',
    topics: [eventTopic(abi[0]), '0x' + pad('ab'), '0x' + pad('cd')], data: '0x' + pad('ff') };
  const bad = { ...good, transactionHash: '0xbb', data: '0x' };
  const rpc = fakeRpc(20, () => [good, bad]);
  const hb = await runOnce({ ...base, rpc, store, windowBlocks: 500 });
  const rows = store.saved[0].rows;
  assert.equal(rows[0].event_name, 'Transfer');
  assert.equal(JSON.parse(rows[0].args).value, '255');
  assert.equal(rows[1].event_name, 'DecodeError');
  assert.equal(hb.events, 2);
});

test('rpc retries "too many concurrent log queries" with backoff, then succeeds', async () => {
  const sleeps = [];
  let calls = 0;
  const fetchImpl = async () => {
    calls++;
    const body = calls < 3 ? { error: { message: 'too many concurrent log queries' } } : { result: '0x10' };
    return { ok: true, json: async () => body };
  };
  const rpc = createRpc({ urls: ['http://a', 'http://b'], fetchImpl, sleep: async (ms) => sleeps.push(ms), rand: () => 0 });
  assert.equal(await rpc.call('eth_blockNumber'), '0x10');
  assert.equal(calls, 3);
  assert.deepEqual(sleeps, [800, 1600]); // concurrent base is 4x400, equal jitter at rand=0 -> half
  assert.equal(rpc.retries(), 2);
});

test('rpc gives up without sleeping past the budget', async () => {
  const fetchImpl = async () => ({ ok: true, json: async () => ({ error: { message: 'too many concurrent log queries' } }) });
  const rpc = createRpc({ urls: ['http://a'], fetchImpl, sleep: async () => { throw new Error('should not sleep'); }, budget: { remaining: () => 100 } });
  await assert.rejects(rpc.call('eth_getLogs'), /concurrent/);
});
