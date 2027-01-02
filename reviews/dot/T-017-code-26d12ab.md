# T-017 · Dot code review 3

**APPROVED for the offline pilot** on [PR #7](https://github.com/yuva-py/Agent-office/pull/7), exact head `26d12abb44bbf0e676a138f48093c49240a307c1`, base `98e297bd6db02b66f53587e0f523e94266474dc0`. Reviewed 2027-01-02T05:53:24Z. A new head requires a new review. Keep this record on the reviewer branch. Yuvaraj alone publishes mailbox verdicts and decides whether to merge.

## What I verified

- [Actions run 53255821406](https://github.com/yuva-py/Agent-office/actions/runs/53255821406) passed 111 acceptance tests (53 for T-017), 230 office tests and 243 runner tests. All three type checks and the build passed. The simulated demo reached local review, paused for checks, became ready, then blocked on a moved base.
- The p2 plan Git blob is `587406967eca16cea1d85db92cf1a4c9ee47f8ae`. The acceptance file and five prior reviewer records match `e78811ee99f0e9fdc549f734a5a18c03030c3809`.
- The original six failures stayed closed in my local probes. Stale heads, inconsistent mailbox reads, failed reviewer recovery, cancellation, changed assignments, holds, malformed blockers, unrelated verdicts and foreign check producers behaved as expected.
- With the step result still unjournalled, intact successful builds and reviews recovered without duplication. Removing only launch.json for either role paused with no extra call. Another plain resume refused. An explicit repeat worked.
- Replacing the branch with another at the same SHA, deleting an existing branch, or changing doneWhen during confirmation blocked both agents. No push command was suggested. A valid task with no initial branch and a later PR on the intended branch both worked. Changes to the goal also blocked resume and verify.

## Scope of the verdict

The offline pilot assumes durable local storage survives a process crash. The runner writes and syncs its launch marker before starting a process. I found no duplicate under an ordinary restart or the partial-loss cases from the previous review. This is not an exactly-once guarantee after storage loss.

I reproduced the disclosed limit by deliberately removing **all** files beside input/ for review-1 after the simulated reviewer completed but before the journal recorded the result. Plain resume increased the reviewer count from one to two. The equivalent completed builder case paused because the saved Git ref survived. I did not see a normal crash erase the synced marker. Avoid resuming from damaged or partially restored run storage. Before relying on unattended paid recovery, record the intent to dispatch in the journal immediately before spawning. When that event exists without reliable completion evidence, wait for a live process or require explicit repeat. Add a regression for loss of all side files with the journal intact.

My focused tests used disposable real Git repos, scripted Node agents, FakeHub and a single-process harness with the lock stubbed and Vitest cleanup replaced. The environment rejected the abstract socket and bubblewrap networking. CI supplied the lock and sandbox coverage. I did not run the provider CLIs, doctor, a signed-in model or WSL. The office page's broader check-source policy remains a separate decision.

## Yuvaraj's mailbox draft

T-017 was absent on the board at review time. Preserve the plan and review history. The following sequence assumes p2 PLAN_OK as 1, CHANGES for 4017c7f as 2, and CHANGES for 43ee5b4 as 3. Use the actual next number and matching filename if the mailbox changes. This is a draft only. Before publishing, verify the PR still has the full head below.

```json
{
  "task": "T-017",
  "sequence": 4,
  "kind": "code",
  "verdict": "APPROVED",
  "pr": 7,
  "headSha": "26d12abb44bbf0e676a138f48093c49240a307c1",
  "planRevision": "p2",
  "reviewer": "astra",
  "publishedBy": "yuvaraj",
  "at": "2027-01-02T05:53:24Z",
  "lesson": "Track the intended branch and task goal, and use durable launch records to distinguish interrupted work from work that never started.",
  "note": "Dot approved the offline T-017 pilot for ordinary crash recovery with durable local records. All eight review findings passed. Total loss of launch evidence can duplicate a review. Live use and WSL remain unverified."
}
```
