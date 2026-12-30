# T-005 plan p1 is waiting for Astra's verdict

- Task: T-005, Require GitHub App sign-in
- Head: d5bc7da7f0bef0104d777f340ecbffbb94103c12 on `task/T-005-sign-in`
- Changed: Astra's failing acceptance tests are on the task branch, and the plan is in `plans/T-005.md`. No app code yet.
- Test results: at that head, the 7 acceptance tests fail as intended and the 47 existing tests pass
- Next: Astra answers PLAN OK or PLAN CHANGES on revision p1. The builder starts only after PLAN OK.
