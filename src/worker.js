import config from '../config.js';
import dashboardHtml from '../dashboard/index.html';
import { buildEventIndex } from './abi.js';
import { createRpc } from './rpc.js';
import { createStore } from './store.js';
import { runOnce } from './indexer.js';
import { createBudget } from './plan.js';

const num = (v, d) => (Number.isFinite(Number(v)) && v !== '' && v != null ? Number(v) : d);
const JSON_HEADERS = { 'content-type': 'application/json; charset=utf-8', 'access-control-allow-origin': '*' };

function json(body, status = 200, cache = 'no-store') {
  return new Response(JSON.stringify(body), { status, headers: { ...JSON_HEADERS, 'cache-control': cache } });
}

async function scheduled(_event, env) {
  const budget = createBudget(num(env.BUDGET_MS, 25000));
  const rpc = createRpc({
    urls: String(env.RPC_URL || 'https://rpc.quai.network/cyprus1').split(',').map((s) => s.trim()).filter(Boolean),
    budget,
    maxRetries: num(env.MAX_RETRIES, 5),
  });
  const eventIndex = buildEventIndex(config.abi);
  const hb = await runOnce({
    rpc,
    store: createStore(env.DB, config.tables || []),
    eventIndex,
    topics: [...eventIndex.keys()],
    address: config.address, // must be the checksummed form: Quai rejects lowercase
    startBlock: config.startBlock,
    windowBlocks: num(env.WINDOW_BLOCKS, 500),
    confirmations: num(env.CONFIRMATIONS, 2),
    budget,
  });
  console.log(JSON.stringify({ run: hb.ok ? 'ok' : 'error', stop: hb.stop_reason, windows: hb.windows, events: hb.events, lag: hb.lag, ms: hb.duration_ms }));
}

async function health(env, url) {
  const staleMs = num(env.STALE_SECS, 600) * 1000;
  const cursorRow = await env.DB.prepare("SELECT block, updated_at FROM cursor WHERE id = 'main'").first();
  const last = await env.DB.prepare('SELECT * FROM heartbeats ORDER BY id DESC LIMIT 1').first();
  const dayStart = new Date().setUTCHours(0, 0, 0, 0);
  const today = await env.DB.prepare('SELECT COUNT(*) AS n FROM heartbeats WHERE ts >= ?').bind(dayStart).first();
  const cursor = cursorRow ? Number(cursorRow.block) : null;
  const head = last ? last.head : null; // head as seen by the last run; /health makes no RPC call
  const lag = cursor !== null && head !== null ? Math.max(0, head - cursor) : null;
  const ageMs = last ? Date.now() - last.ts : null;
  const body = {
    ok: Boolean(last && last.ok && ageMs < staleMs),
    chain: 'quai-cyprus1',
    cursor,
    head,
    lag,
    last_run: last
      ? { at: last.ts, age_ms: ageMs, duration_ms: last.duration_ms, ok: Boolean(last.ok), stop_reason: last.stop_reason, events: last.events, windows: last.windows, retries: last.retries, error: last.error }
      : null,
    runs_today: Number(today ? today.n : 0),
    now: Date.now(),
  };
  if (url.searchParams.get('history') === '1') {
    const { results } = await env.DB.prepare('SELECT ts, head, lag, events, duration_ms, ok FROM heartbeats ORDER BY id DESC LIMIT 50').all();
    body.history = results.reverse();
  }
  return json(body, 200, 'public, s-maxage=15');
}

async function events(env, url) {
  const q = url.searchParams;
  const from = Math.max(0, num(q.get('from'), 0));
  const to = num(q.get('to'), Number.MAX_SAFE_INTEGER);
  const limit = Math.min(200, Math.max(1, num(q.get('limit'), 50)));
  const name = q.get('event');
  const sql = `SELECT block_number, tx_hash, log_index, address, event_name, args FROM events
    WHERE block_number >= ? AND block_number <= ?${name ? ' AND event_name = ?' : ''}
    ORDER BY block_number DESC, log_index DESC LIMIT ?`;
  const binds = name ? [from, to, name, limit] : [from, to, limit];
  const { results } = await env.DB.prepare(sql).bind(...binds).all();
  return json({ count: results.length, events: results.map((r) => ({ ...r, args: JSON.parse(r.args) })) }, 200, 'public, s-maxage=10');
}

export default {
  scheduled,
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method !== 'GET' && request.method !== 'HEAD') return json({ error: 'method not allowed' }, 405);
    try {
      if (url.pathname === '/health') return await health(env, url);
      if (url.pathname === '/events') return await events(env, url);
      if (url.pathname === '/') {
        return new Response(dashboardHtml, {
          headers: {
            'content-type': 'text/html; charset=utf-8',
            'cache-control': 'public, max-age=60',
            'content-security-policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'",
            'x-content-type-options': 'nosniff',
          },
        });
      }
      return json({ error: 'not found' }, 404);
    } catch (err) {
      return json({ error: 'internal', detail: String(err && err.message).slice(0, 200) }, 500);
    }
  },
};
