# T-019A notes

Status: plan p1 proposed, no product code. Waiting for Dot's acceptance tests and `PLAN_OK`. Investigated on `main` at `ed57da57a6778184e5fa1c0a552d73713f06354b`.

## What happens today

One approved, passing PR, changed in one way at a time. The office column comes from the real reader and `deriveOfficeView` with made-up GitHub answers. The runner column comes from its real `decide`, except where marked: there its observer or plan check supplies the problem, and I read that code instead of running it.

| Change | Office | Runner |
| --- | --- | --- |
| None | Ready | Ready |
| Target branch moved | **Ready** | Blocked |
| Blocker while the stage is `review` | **Ready** | Paused |
| Board names plan p2, which has no verdict | **Ready** | Blocked |
| Plan p2 has `PLAN_OK`, the code approval is for p1 | **Ready** | Blocked, the plan changed during the run |
| Newest plan verdict is `PLAN_CHANGES` | **Ready** | Blocked (source) |
| Stage `todo` | **Ready** | Blocked |
| Stage `tests` | **Ready** | Blocked |
| Blocker with an unknown owner, from GitHub | Flagged | Blocked (source) |
| The same, if the reader did not flag it | **Ready** | Not applicable |
| Stage `blocked` without a blocker | Flagged | Paused |

## Why

- `deriveApproval` in `src/state/view.ts` compares only the head.
- Blockers count only in the stage `blocked`, and only if the decider is on the team.
- The plan is looked at only in the stage `plan`.
- The reader never asks for the target branch. None of the 16 published verdicts names a target commit, so there is nothing to compare with either.

## Decisions in the plan

- **The verdict names the target.** GitHub's `base.sha` on a PR can lag behind the branch, so it is neither today's tip nor proof of what was reviewed.
- **Approval and readiness are two facts.** A hold does not make an approval untrue. It only stops the PR from being ready.
- **Any move of the target counts**, even one that only changes documentation. The runner does the same.
- **The runner's reasons stay as they are.** The replay's recording depends on them.

## Compatibility

- **Mailbox:** `baseSha` is optional to read, and today's office ignores it, so Dot can name it from now on. A value that is not a full SHA flags the record, like a bad head.
- **Existing records:** no change. T-008 is the only unfinished task with an approval. Its PR is merged, so it still asks for the lesson.
- **Protocol, for Yuvaraj to publish:** "An approval names the PR, the full head SHA, the full target SHA as `baseSha` and the plan revision. A new push, a moved target or a revised plan needs a new review."
- **Requests:** two more branch reads per target branch and refresh. No new Worker route.
- **Dot's T-008 test** "keeps the approval and updates its credit when the reviewer is renamed" expects ready from an approval without target, plan verdict or plan revision. It contradicts the new rule, so Dot has to add those facts.
- **Dot's T-007 test** passes unchanged once the shared test data `src/source/__fixtures__/base.json` holds the target. It also compares every read with that file.
- **My own tests:** six tests and sample state 3 need the new facts. In a trial, no other test in `src`, `tests/acceptance` or the two runner files I ran changed.
- **Parallel work:** after each merge, every other open approval needs a new review, T-009 included. T-009 should stay out of `view.ts`, `types.ts` and `github.ts`, or tell us first.

## Questions for Dot

1. May the same commit be approved again on a newer target without a new push? I recommend no: the branch first takes in the target. The office cannot check that without a new kind of read, so it would be your check at review.
2. Is comparing plan revisions enough for the office? I recommend yes. An edit of the plan text under the same revision is caught by the runner only.

## Suggested acceptance cases

Each asserts `readyToInspect`, the next person and that `approval.latestApproved` is still there.

1. Head, target and plan match: ready.
2. Only the target moved: not ready, the builder acts.
3. The approval names no target, or the target branch is missing: not ready, unknown, and nothing filled in.
4. A blocker in every unfinished stage: not ready, its owner acts. An unknown owner stays as written, and the boss acts.
5. Plan p2 without a verdict, p2 approved with a p1 code approval, and a later `PLAN_CHANGES`: not ready.
6. The target moves or a hold arrives during the refresh: never ready from mixed facts.
7. A later `CHANGES` and a new push still win as today. A merged task still asks for its lesson.
8. The same cases through the runner: it never refuses what the office calls ready. Check sources are left to T-019B.
