// D1 access. Events are upserted by (tx_hash, log_index), so replays are safe.

const SAFE_IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;
const CHUNK = 50;

const EVENT_SQL = `INSERT INTO events (block_number, block_hash, tx_hash, log_index, address, event_name, topic0, topics, data, args)
VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
ON CONFLICT(tx_hash, log_index) DO UPDATE SET block_number=excluded.block_number, block_hash=excluded.block_hash,
 event_name=excluded.event_name, topics=excluded.topics, data=excluded.data, args=excluded.args`;

/**
 * @param db D1 binding
 * @param tables optional per-event tables: [{ event, table, columns: { argName: 'column_name' } }]
 *   Table DDL is yours (see README); (tx_hash, log_index, block_number) columns are filled for you.
 */
export function createStore(db, tables = []) {
  for (const t of tables) {
    const idents = [t.table, ...Object.values(t.columns)];
    if (!idents.every((i) => SAFE_IDENT.test(i))) throw new Error(`unsafe identifier in table config for ${t.event}`);
  }
  const byEvent = new Map(tables.map((t) => [t.event, t]));

  return {
    async getCursor() {
      const row = await db.prepare("SELECT block FROM cursor WHERE id = 'main'").first();
      return row ? Number(row.block) : null;
    },

    async saveBatch(rows, toBlock) {
      const stmts = [];
      for (const r of rows) {
        stmts.push(
          db.prepare(EVENT_SQL).bind(r.block_number, r.block_hash, r.tx_hash, r.log_index, r.address, r.event_name, r.topic0, r.topics, r.data, r.args),
        );
        const t = r.decoded && byEvent.get(r.decoded.name);
        if (t) {
          const cols = Object.entries(t.columns);
          const names = ['tx_hash', 'log_index', 'block_number', ...cols.map(([, c]) => c)];
          const sql = `INSERT OR REPLACE INTO ${t.table} (${names.join(', ')}) VALUES (${names.map(() => '?').join(', ')})`;
          stmts.push(db.prepare(sql).bind(r.tx_hash, r.log_index, r.block_number, ...cols.map(([a]) => String(r.decoded.args[a]))));
        }
      }
      // Event writes are idempotent, so chunking is safe; the cursor goes last and never regresses.
      for (let i = 0; i < stmts.length; i += CHUNK) await db.batch(stmts.slice(i, i + CHUNK));
      await db
        .prepare(
          "INSERT INTO cursor (id, block, updated_at) VALUES ('main', ?, ?) ON CONFLICT(id) DO UPDATE SET block = MAX(block, excluded.block), updated_at = excluded.updated_at",
        )
        .bind(toBlock, Date.now())
        .run();
    },

    async writeHeartbeat(h) {
      await db
        .prepare(
          'INSERT INTO heartbeats (ts, started_at, duration_ms, from_block, to_block, head, lag, events, windows, retries, ok, stop_reason, error) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)',
        )
        .bind(Date.now(), h.started_at, h.duration_ms, h.from_block, h.to_block, h.head, h.lag, h.events, h.windows, h.retries, h.ok, h.stop_reason, h.error)
        .run();
      await db.prepare('DELETE FROM heartbeats WHERE id < (SELECT MAX(id) FROM heartbeats) - 1000').run();
    },
  };
}
