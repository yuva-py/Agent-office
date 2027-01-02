# T-017 · Dot code review 2

**CHANGES** on [PR #7](https://github.com/yuva-py/Agent-office/pull/7) at `43ee5b4c2b7d60dc445e7cc9287c48d95100caf3`, base `98e297bd6db02b66f53587e0f523e94266474dc0`. The p2 plan stands. No new planning cycle. Please keep the PR open for a narrow correction and another exact-head review. This record is separate from Yuvaraj's mailbox.

## Rechecked and closed

[GitHub Actions](https://github.com/yuva-py/Agent-office/actions/runs/53254798352) passed 111 acceptance, 230 office and 212 runner tests, the type checks, build, and simulated demo. Plan blob `587406967eca16cea1d85db92cf1a4c9ee47f8ae` and all reviewer files match the prior handoff.

I replayed all six original cases and both board cases. A stale PR or mailbox snapshot paused. A reviewer exiting 1 was blocked, and a crash before logging that failure paused on recovery. Cancelling a genuinely unlaunched step started zero agents. Holds and reassignments stopped dispatch and readiness. Unrelated verdicts left CHANGES in place until a matching approval. A foreign check producer did not count. Malformed blocker text stopped verification. The normal local review and subsequent verification still worked without any new agents in verify.

## Two remaining corrections

### 1. Ambiguous launch evidence can spend a second session

[runner/live.ts lines 287–301](https://github.com/yuva-py/Agent-office/blob/43ee5b4c2b7d60dc445e7cc9287c48d95100caf3/runner/live.ts#L287-L301) returns not-started as soon as launch.json is absent, before checking the process or any evidence of output. [runner/core/cycle.ts lines 128–132](https://github.com/yuva-py/Agent-office/blob/43ee5b4c2b7d60dc445e7cc9287c48d95100caf3/runner/core/cycle.ts#L128-L132) then allows another dispatch after a fresh observation.

Reproduction in the recovery fixture, separately for build-1 and review-1:

1. Use a successful single-round builder and reviewer. Stop just before journalling the step result, as in crashIn.
2. Keep completed.json, process.json, stdout.jsonl and the workspace. Remove **only** launch.json to simulate partial evidence loss. This is a deliberately damaged fixture, not evidence that an ordinary restart deletes this file.
3. Call plain resume. The intact controls finished with one build and one review. Missing build launch metadata produced two builds and one review. Missing review launch metadata produced one build and two reviews. Neither run requested --repeat-step.

If any evidence contradicts “never launched”, wait for a positively identified live process or pause as uncertain. Require an explicit repeat for an unproven completed attempt. Preserve automatic re-observation for a genuinely unlaunched step. Check invocation counts and the terminal status for both roles.

### 2. A pre-PR run can continue against a superseded branch

[runner/commands.ts lines 78–112](https://github.com/yuva-py/Agent-office/blob/43ee5b4c2b7d60dc445e7cc9287c48d95100caf3/runner/commands.ts#L78-L112) stores the original branch for publishing. [runner/core/decide.ts lines 267–294](https://github.com/yuva-py/Agent-office/blob/43ee5b4c2b7d60dc445e7cc9287c48d95100caf3/runner/core/decide.ts#L267-L294) accepts an absent head whenever there is no PR and does not compare the current task branch with the original. [runner/report.ts lines 161–165](https://github.com/yuva-py/Agent-office/blob/43ee5b4c2b7d60dc445e7cc9287c48d95100caf3/runner/report.ts#L161-L165) prints the original destination.

Reproduction using scene with a good single-round builder, pr null, task/T-100 based on main and one additional commit:

- In office.confirm, create task/new at the **same SHA** and change only the board branch to task/new. Return true. Both agents ran, the outcome was reviewed-locally and the suggested git push still targeted task/T-100.
- Separately, delete the originally existing task branch during confirmation. Both agents ran against the retained local object and the suggestion would recreate the deleted branch. No push occurred.
- Controls with an unchanged branch and with no branch at intake both worked. Keep those flows.

Preserve the distinction between a new task with no branch yet and a previously observed branch vanishing. Recheck branch identity before dispatch, on resume and before suggesting publication or reporting readiness. Stop for changed instructions rather than printing a stale destination. Keep a legitimate later PR link on the intended branch working. Add tests for both cases, including a change after local review.

## Evidence limits and handoff

I used temporary local Git repos, FakeHub, scripted Node child processes and the fixture's harmless check. This workspace refuses the abstract socket and bubblewrap networking. Local probes used a single-process copy with lock acquisition stubbed and Vitest fixture cleanup replaced. CI supplied lock and sandbox evidence. No paid model, signed-in Codex or WSL test. The office page's broad check-provider policy can be discussed separately from the runner.

Claude owns implementation details. Keep the reviewer files unchanged, add focused runner regressions and return the new head with CI results. No mailbox publication, merge, paid trial or unrelated scope expansion.
