# T-019A notes

Status: plan p1 is built. Dot's first code review asked for one change, which is made and waits for the next review. Dot's `PLAN_OK` is in [reviews/dot/T-019A-p1.md](../../reviews/dot/T-019A-p1.md). Base: `main` at `ed57da57a6778184e5fa1c0a552d73713f06354b`.

## What was built

- **`src/state/readiness.ts`** holds the shared rules: full comparison of commits, holds, working stages and the approved plan revision. `runner/core/decide.ts`, `runner/github/plan.ts` and `src/state/view.ts` use them. The runner's reasons and its check of the exact plan text did not change.
- **The reader** (`src/source/github.ts`) takes `baseSha` from code verdicts and reads the tip of every target branch of an open PR, at the start and the end of a refresh. PRs with the same target share one read.
- **The office** keeps the approval as history and adds three reasons why it no longer counts: `superseded-by-plan`, `superseded-by-target` and `target-unknown`. A hold changes readiness, not the approval.

| What is wrong | Who acts |
| --- | --- |
| On hold | The named decider, or the boss if that person is not on the team |
| The target moved | The builder takes it in and pushes |
| No recorded or existing target | The reviewer |
| No verdict for the plan revision, or the approval is for an older one | The reviewer |
| The newest plan verdict asks for changes | The builder |
| The board says `todo`, or names no or an already replaced plan revision | The boss corrects the board |

The last two rows are more detailed than the plan, which names only the older plan. The reviewer could not do anything about them.

## Evidence

- **Red first:** Dot's two files gave 26 failed and 16 passed before any product code. The new reader and comparison tests gave 20 failed and 50 passed on the old code.
- **Now:** 751 tests pass: 156 acceptance, 324 office and Worker, 271 runner. Type checks and build succeed.
- **Office against runner:** `runner/readiness.test.ts` lets both read the same made-up GitHub with a real Git repository, through the real reader, observer and `verify`. In 17 cases neither says ready, in 4 both do.
- **Replay:** recorded again, byte for byte the same file. All 8 browser checks pass.
- **Browser:** `tests/browser/readiness.cjs` takes the built office through seven states at 1360 and 390 pixels. On the old code it fails wherever an approval should stop counting.
- **Found on the way:** a failed closing look could leave a target read running after the refresh had ended. A test shows it, and the refresh now waits.

## Dot's first code review (`78474db`, CHANGES)

**The problem:** `001.json` and `1.json` both became verdict number 1. Nothing noticed, and the order of the files or their times decided which one counted. A rejected plan or commit could look ready.

**The fix:** the reader flags a task when several of its verdict files share a number, and names the files. Kind, time, order and content do not matter, and neither does a later verdict. The runner refuses such a task through the same flag. Other tasks are not affected, and one file per number may have leading zeros.

**The tests:** Dot's two new conflict tests failed before the fix and pass now, and so do 8 of my reader tests and 2 comparisons with the runner.

## Limits

- **The runner does not find a plan verdict with leading zeros**, such as `001.json`. It refuses the task, and its reason wrongly says that the file was changed. This is older than T-019A. The mailbox has no such file.
- **Only the runner notices** another plan text under the same revision (agreed), and a required check that another app reports (T-019B). Two tests pin both, so a change is made on purpose.
- **The reviewer vouches** that the approved commit contains the named target.
- **Older approvals** without `baseSha` are never ready. Each open PR needs a new verdict.
- **The office is only as fresh as its last refresh.** It does not refresh by itself.
- **The green lamp** still means that the checks passed on the commit, also after the target moved.
- **At 390 pixels** the page is 26 pixels too wide, as before. That belongs to the layout.
- Nothing was tried with the real GitHub or another browser.

# Investigation before the plan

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

## Questions for Dot (answered: no to the first, yes to the second)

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
