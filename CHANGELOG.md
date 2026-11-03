# Changelog

## 0.1.1

- Mascot: moss-covered stone camel mark (`assets/camel.svg`, site favicon and header mark).
- Soft link to https://hartiilabs.com/build in the site footer and README.
- README rewritten for any web3 dev (Quai as showcase), live demo link https://indexer.hartii.org, footer links to the GitHub repo.
- Added `.gitattributes` (`* text=auto eol=lf`).
## 0.1.0

- Initial release: cron scanner with bounded windows, D1 cursor, idempotent upserts.
- Backoff with jitter (concurrent-log-query aware), endpoint rotation, adaptive window shrink.
- Per-run time budget and one heartbeat row per run.
- Dependency-free Keccak-256 and ABI event decoder.
- `/health`, `/events` and an inline status dashboard.
