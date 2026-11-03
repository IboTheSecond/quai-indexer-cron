# Contributing

1. Fork, branch, keep the diff small and focused.
2. `npm test` must exit 0. Add a test first for any behavior change (the window planner, cursor, backoff and decoder are fence-tested).
3. Keep the runtime dependency-free; `wrangler` is the only dev dependency.
4. Never commit secrets, Cloudflare account or database ids, or real deployment config.
5. Dashboard: dark ink / white / red `#e5322d`, no gold, must stay usable at 375px.
6. Commit messages: imperative, one logical change each.

By contributing you agree your work is released under the MIT license.
