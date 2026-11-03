<img src="assets/camel.svg" width="80">

# quai-indexer-cron

A small, dependency-free Cloudflare Worker that indexes **Quai Network** contract events into **D1** on a cron, with a heartbeat per run and a status dashboard. It works on any EVM-style RPC; tuned for Quai's log limits.

Live demo: https://indexer.hartii.org

- Bounded `eth_getLogs` windows, resumable cursor, idempotent upserts
- Exponential backoff with jitter, including Quai's `too many concurrent log queries`
- Hard time budget per run (stops at ~25 s, the next cron resumes)
- One heartbeat row per run (never per block), `/health`, `/events`, and a dashboard at `/`
- Decodes events from a JSON-ABI fragment list with a built-in Keccak and ABI decoder (no `ethers`/`quais` bundled)

Defaults target Quai mainnet, chain 9, Cyprus-1 (`https://rpc.quai.network/cyprus1`).

## Why

Indexing a handful of contracts does not need a server, a websocket or a paid plan. A cron that scans a bounded block range, writes it atomically and records a heartbeat is easy to reason about, easy to resume after an outage, and fits comfortably inside Cloudflare's free tier.

## 5-minute deploy

```bash
git clone <this repo> && cd quai-indexer-cron
npm install                                   # wrangler only
npx wrangler d1 create quai-indexer           # copy the database_id it prints
cp wrangler.toml.example wrangler.toml        # paste database_id
cp config.example.js config.js                # set address, startBlock, abi
npx wrangler d1 execute quai-indexer --remote --file=schema.sql
npx wrangler deploy
curl https://<your-worker>.workers.dev/health
```

`/health` returns `ok:false` until the first cron fires (within 2 minutes). Local try-out: `npm run dev`, then `curl "http://localhost:8787/cdn-cgi/handler/scheduled"`.

`wrangler.toml` and `config.js` are git-ignored on purpose: they hold your database id and contract details.

## Configuration

`config.js` (address, startBlock, ABI, optional per-event tables) and `wrangler.toml` vars:

| Var | Default | Meaning |
|---|---|---|
| `RPC_URL` | `https://rpc.quai.network/cyprus1` | Comma-separated endpoints; rotated on retry |
| `WINDOW_BLOCKS` | `500` | Max blocks per `eth_getLogs`; halves automatically on range errors |
| `CONFIRMATIONS` | `2` | Blocks behind head that are not scanned yet |
| `BUDGET_MS` | `25000` | Wall-clock budget per run |
| `MAX_RETRIES` | `5` | Per RPC call |
| `STALE_SECS` | `600` | `/health` `ok` turns false if the last run is older |

Quai notes: use the **checksummed** contract address (the RPC rejects lowercase), and addresses start `0x00`. Decoded address values are stored lowercase; compare case-insensitively.

## API

| Route | Returns |
|---|---|
| `GET /` | Dashboard |
| `GET /health` | `{ok, cursor, head, lag, last_run, runs_today}`; `?history=1` adds the last 50 heartbeats. `Cache-Control: s-maxage=15`. `head` is the head seen by the last run; the endpoint makes no RPC call |
| `GET /events?from=&to=&limit=&event=` | Newest first, `limit` max 200, `args` decoded as JSON, integers as decimal strings |

## Architecture

```
          cron */2 * * * *
                 |
                 v
   +-------------------------------+        eth_blockNumber
   |  scheduled()  (src/worker.js) | -----> eth_getLogs [from..to]  --> Quai RPC
   |   runOnce()  (src/indexer.js) | <-----  retry: backoff + jitter, rotate URLs
   +---------------+---------------+
                   | decode (src/abi.js) per window
                   v
   +-------------------------------+
   |  D1                           |
   |   events      upsert by (tx_hash, log_index)
   |   cursor      MAX(block), written after the batch
   |   heartbeats  one row per run
   +---------------+---------------+
                   ^
                   |  fetch()
   browser --> /  /health  /events   (edge-cached 10-15 s)
```

Ordering guarantee: events are written first, the cursor last. A crash in between replays the same window, and the upserts make that harmless.

## Why cron + D1 beats websockets on a free tier

- A websocket subscriber must stay alive; Workers do not. It needs a Durable Object or an external host, and both cost money or add a moving part.
- A dropped socket silently loses events. A cursor never does: the next run starts at `cursor + 1`.
- A cron wakes only when due, so request and CPU use is flat and predictable, and the free tier's 100k requests/day is a non-issue at one run per two minutes.
- Replay and backfill are the same code path as normal operation: lower the cursor, wait.
- The trade-off is latency: events land up to a cron interval plus confirmations late. If you need sub-second, add a websocket on top; keep the cron as the source of truth.

## Limits

| Limit | Value | Note |
|---|---|---|
| Cron granularity | 1 minute | Default 2 minutes |
| Worker run budget | ~25 s here | Cron Workers can run longer; the budget keeps it well clear of limits and RPC timeouts |
| `eth_getLogs` window | 500 blocks default | Quai limits windows; the indexer halves on range errors |
| RPC concurrency | Low | `too many concurrent log queries` is retried with 4x backoff |
| D1 rows | 5 GB per database (free) | Raw `topics`/`data` are kept; prune old events if you do not need them |
| Subrequests per run | 50 (free) | Each window is one `getLogs`; budget and window size keep a run under this |
| Heartbeats | ~1000 newest kept | Pruned each run |
| ABI types | address, bool, uintN, intN, bytesN, string, bytes | No arrays or tuples; such logs are stored raw as `DecodeError` |
| Block timestamps | Not fetched | Add an `eth_getBlockByNumber` call if you need them |
| Reorgs | Not rewound | `CONFIRMATIONS` is the only protection |

Check the current Cloudflare limits docs before relying on the figures above; they change.

## Per-event tables

Create a table yourself (see the commented example in `schema.sql`) and map it in `config.js` under `tables`. The worker fills `tx_hash`, `log_index`, `block_number` plus your mapped columns.

## Tests

`npm test` runs the node:test suite: window planner, backoff schedule, cursor monotonicity, time budget, RPC retry, and log decoding. No network needed.

## License

MIT, Hartii Labs 2026. See `LICENSE`.

Built by Hartii Labs. Want it built for you? https://hartiilabs.com/build
