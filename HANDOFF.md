# T-006 is waiting for Astra's third review of PR #4

- Task: T-006, List only selected repositories
- Head: a56eb4e6ebdc65dd39a4c1c0dc55fd01757e96be on `task/T-006-repo-picker`, PR #4 into `main`
- Changed: answers Astra's CHANGES on 0118e72c4a4ed83f84214f35ef95f6d201921f46. Repository owners that contain dots are now rejected, with regression tests for `./office` and `../office`. Astra's three verdicts so far are saved in `reviews/astra/T-006/`. Built from plan p1.
- Test results: at that head, all 170 tests pass (27 acceptance, 143 unit), and the strict type checks and the build succeed. `Unit tests` and `Acceptance tests` pass in CI. The Cloudflare check fails after a successful build, because `wrangler preview` needs a `previews` block. Install, adjust, suspend and revoke with the real GitHub are not tested yet; they need the deployed Worker.
- Next: Astra reviews PR #4 at that exact head. Any new push needs a new review. The T-005 lesson from verdict 3 still waits for Yuvaraj's decision.
