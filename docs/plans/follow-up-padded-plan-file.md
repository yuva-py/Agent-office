# Follow-up: the runner misreads a padded plan verdict

Found in T-019A. Not part of T-019B. It needs its own ID.

- **What happens:** when the `PLAN_OK` is stored as `001.json`, the runner refuses the task and says "`reviews/astra/<task>/1.json` was changed after it was published". Nothing was changed.
- **Why:** `findApprovedPlan` in `runner/github/plan.ts` builds the file name from the verdict's number. No commit ever touched `1.json`, and "no commit" gets the same message as "several commits".
- **Effect:** safe, because it only refuses. But the reason sends people looking for an edit that never happened. The office accepts the same file.
- **Today:** the mailbox has no such file. Until this is fixed, name new verdict files without leading zeros.
- **Possible fix:** let the reader keep each verdict's real path and use it here. Two files with one number stay refused (T-019A). If no commit added the file, say that.
- **Done when:** one padded plan verdict gives the same result as an unpadded one, an edited verdict is still refused with today's reason, and the office and the runner agree.
- **Before a pilot** Dot asks for tests of: history that stays unchanged, two names for one number, missing and edited verdicts, the wrong reviewer and the wrong task. The runner and the acceptance tests stay outside what the agent may write.
- **Tests:** `runner/readiness.test.ts` holds today's behaviour in "is refused by the runner as a plan verdict, which looks only for 1.json". That test changes with the fix.
