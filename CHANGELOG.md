# Changelog

## 0.1.0

- Initial release: cron scanner with bounded windows, D1 cursor, idempotent upserts.
- Backoff with jitter (concurrent-log-query aware), endpoint rotation, adaptive window shrink.
- Per-run time budget and one heartbeat row per run.
- Dependency-free Keccak-256 and ABI event decoder.
- `/health`, `/events` and an inline status dashboard.
