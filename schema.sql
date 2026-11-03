-- quai-indexer-cron schema. Apply with: wrangler d1 execute <DB_NAME> --remote --file=schema.sql

CREATE TABLE IF NOT EXISTS cursor (
  id         TEXT PRIMARY KEY,          -- always 'main'
  block      INTEGER NOT NULL,          -- last block fully scanned and written
  updated_at INTEGER NOT NULL           -- unix ms
);

-- One row per cron run (never per block). Pruned to the newest ~1000 by the worker.
CREATE TABLE IF NOT EXISTS heartbeats (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  ts          INTEGER NOT NULL,         -- unix ms when the run finished
  started_at  INTEGER NOT NULL,
  duration_ms INTEGER NOT NULL,
  from_block  INTEGER,
  to_block    INTEGER,                  -- cursor after the run (NULL if nothing was scanned)
  head        INTEGER,
  lag         INTEGER,                  -- head - cursor, in blocks
  events      INTEGER NOT NULL DEFAULT 0,
  windows     INTEGER NOT NULL DEFAULT 0,
  retries     INTEGER NOT NULL DEFAULT 0,
  ok          INTEGER NOT NULL DEFAULT 1,
  stop_reason TEXT,                     -- caught_up | budget | error
  error       TEXT
);
CREATE INDEX IF NOT EXISTS heartbeats_ts ON heartbeats (ts);

-- Raw + decoded events. args is JSON; integers are decimal strings (wei-safe, never floats).
CREATE TABLE IF NOT EXISTS events (
  tx_hash      TEXT NOT NULL,
  log_index    INTEGER NOT NULL,
  block_number INTEGER NOT NULL,
  block_hash   TEXT,
  address      TEXT NOT NULL,
  event_name   TEXT NOT NULL,           -- Unknown / DecodeError when the ABI could not decode it
  topic0       TEXT,
  topics       TEXT NOT NULL,           -- JSON array
  data         TEXT,
  args         TEXT NOT NULL,           -- JSON object
  PRIMARY KEY (tx_hash, log_index)
);
CREATE INDEX IF NOT EXISTS events_block ON events (block_number, log_index);
CREATE INDEX IF NOT EXISTS events_name ON events (event_name, block_number);

-- Optional per-event table example (enable via config.tables). Amounts stay TEXT.
-- CREATE TABLE IF NOT EXISTS transfers (
--   tx_hash TEXT NOT NULL, log_index INTEGER NOT NULL, block_number INTEGER NOT NULL,
--   from_addr TEXT, to_addr TEXT, value TEXT,
--   PRIMARY KEY (tx_hash, log_index)
-- );
