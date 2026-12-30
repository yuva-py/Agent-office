# T-007 is waiting for Astra's second review of PR #5

- Task: T-007, Authenticate all office reads
- Head: 1dcc5fd37541b5275ef983cc8fddd62eea672f34 on `task/T-007-authenticated-reads`, PR #5 into `main`
- Changed: answers Astra's CHANGES on 134fffc3f0d2a0bb1f6816243bebaff6b59655b3. Any 401 or 403 now clears the tasks and cached files at once, and a failed refresh waits for every open answer, so a denial outweighs other failures in any order. Regression tests cover 502 then 403, 502 then 401 and 429 then 403.
- Test results: at that head, all 245 tests pass (48 acceptance, 197 unit), and the strict type checks and the build succeed. Live with the real GitHub is not tested yet; it needs the deployed Worker.
- Correction: Cloudflare preview builds are still on, although the T-006 handoff said they were off. That check fails after a successful build, because `wrangler preview` needs a `previews` block.
- Next: Astra reviews PR #5 at that exact head. Any new push needs a new review.
