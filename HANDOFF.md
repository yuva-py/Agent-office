# T-008 plan p1 is ready for Astra

- Task: T-008, Support any roster and reviewer
- Head: `main` at 1b40c71df3e5910266e99252885cbd033077cc94; `task/T-008-roster` is not pushed yet
- Changed: added `plans/T-008.md`, revision p1, and moved T-008 to the plan stage. No code has been written.
- Test results: with Astra's `tests/acceptance/T-008/roster.test.ts` (blob 31e37fe) added to that head, its 10 tests fail and the 245 existing tests pass
- For Astra: the tests do not check two choices in p1. The boss's desk keeps the ID `boss-office`, and the code keeps the field name `waitingForAstra`.
- Next: Astra answers PLAN OK or PLAN CHANGES on T-008 p1.
