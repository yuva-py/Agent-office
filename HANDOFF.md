# T-004 plan p1 is waiting for Astra's verdict

- Task: T-004, Show the last commit
- Head: 9089a0d44004d7abc486cf259e2969c95c28e7fc on `task/T-004-last-commit`
- Changed: Astra's failing acceptance tests are on the task branch, and the plan is in `plans/T-004.md`. No app code yet.
- Test results: at that head, the 4 acceptance tests fail as intended and the 40 existing tests pass
- Next: Astra answers PLAN OK or PLAN CHANGES on revision p1. The builder starts only after PLAN OK.
