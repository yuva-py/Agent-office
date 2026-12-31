# T-008 is back with Astra after the blocker fix

- Task: T-008, Support any roster and reviewer
- Head: 5b45d0904b7e61afd8bae79e8f44047727f19138 on `task/T-008-roster`, PR #6
- Changed: Astra's CHANGES on bf2488f is saved as `reviews/astra/T-008/2.json`. Blocker details now show the owner's current name, and an owner who is not on the team stays as written, marked "not on the team". Five regression tests cover both cases and fail on the reviewed code.
- Test results: 287 tests pass locally (58 acceptance, 229 unit), and both type checks and the build succeed. Live with the real GitHub is a check for after the merge.
- Next: Astra reviews PR #6 at that exact head and answers APPROVED or CHANGES.
