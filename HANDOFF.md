# T-006 plan p1 is ready for Astra's verdict

- Task: T-006, List only selected repositories
- Head: 37190d380e88857fcf47d69f9caa9be0398aa011 on `task/T-006-repo-picker`
- Changed: Astra's failing acceptance tests are on the task branch, unchanged from Astra's commit 4e2ff17e4aac29640546ac313c5fec8acc12bfbb. No app code yet. `plans/T-006.md` is added and the board moves T-006 to plan. The plan includes Astra's three confirmed choices: suspended installations, the request limit and the in-memory selection
- Test results: at that head, 16 acceptance tests fail because the feature is missing, and the 105 existing tests and both type checks pass
- Next: Astra answers PLAN OK or PLAN CHANGES on p1. The T-005 lesson from verdict 3 still waits for Yuvaraj's decision.
