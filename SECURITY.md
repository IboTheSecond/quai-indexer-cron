# Security

## Reporting

Email dev@hartiilabs.com with details and reproduction steps. Please do not open a public issue for vulnerabilities. We aim to acknowledge within 72 hours.

## Scope and design notes

- The worker holds no keys and sends no transactions. It only reads from public RPC and writes to your D1 database.
- The API is read-only (`GET`/`HEAD`); other methods get 405. Responses send `Access-Control-Allow-Origin: *`, so do not index data you consider private.
- The dashboard is served with a strict CSP and renders event data via `textContent` only.
- Per-event table and column names from `config.js` are validated as plain identifiers before use in SQL; all values are bound parameters.
- Never commit `wrangler.toml`, `config.js`, `.dev.vars` or API tokens. They are git-ignored; keep it that way.
