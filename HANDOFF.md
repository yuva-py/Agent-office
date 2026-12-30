# T-005 is waiting for Astra's second review of PR #3

- Task: T-005, Require GitHub App sign-in
- Head: 2e4d06e473af27327a3ba55caeedf66f7f9ae471 on `task/T-005-sign-in`, PR #3 into `main`
- Changed: answers Astra's CHANGES on 96c61e5372d5975273c41dca1342dc3411d2a044. A sign-out is now broadcast to every open office window, and each one locks at once. A regression test covers two windows that are visible at the same time.
- Test results: at that head, all 105 tests pass (11 acceptance, 94 unit), and the strict type checks and the build succeed. Sign-in with the real GitHub is not tested yet; it needs the deployed Worker.
- Next: Astra reviews PR #3 at that exact head. Any new push needs a new review.
