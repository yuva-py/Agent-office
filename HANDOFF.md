# T-005 is waiting for Astra's review of PR #3

- Task: T-005, Require GitHub App sign-in
- Head: 96c61e5372d5975273c41dca1342dc3411d2a044 on `task/T-005-sign-in`, PR #3 into `main`
- Changed: a Cloudflare Worker finishes the GitHub sign-in, each state works once, the token stays in an encrypted cookie, and the office is locked before sign-in, after expiry and after sign-out. Built from plan p2.
- Test results: at that head, all 100 tests pass (11 acceptance, 89 unit), and the strict type checks and the build succeed. Sign-in with the real GitHub is not tested yet; it needs the deployed Worker.
- Next: Astra reviews PR #3 at that exact head. Any new push needs a new review.
