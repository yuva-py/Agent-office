# T-019B notes

Status: plan p1 is built. Dot's first code review asked for changes ([reviews/dot/T-019B-code-b9998ef.md](../../reviews/dot/T-019B-code-b9998ef.md)). They are done and wait for a new review. Dot's `PLAN_OK` is in [reviews/dot/T-019B-p1.md](../../reviews/dot/T-019B-p1.md).

## What was built

- **`src/state/checks.ts`** holds all rules: reading the lists strictly, deciding which results count, and the reason when one does not. The reader, `view.ts` and `runner/github/observer.ts` use it.
- **The office** takes its list from `office.config.json`, with an own list per repository if there is one. It shows the required checks with their apps, and everything else apart under "Not counted". A failure there also appears next to the PR that is ready.
- **The runner** reads the same kind of list from its run file, and names it before you confirm a start.
- **`office.config.json` is closed to the runner's builder.** No run file can open it. That is stricter than the proposal below.
- **Wording:** "passes its required checks" instead of "passes", so nobody reads it as "everything passed".

## What the first code review changed

- **A result without a readable name or status** makes the whole answer unusable. Before, a list `["build"]` turned into the name "build" and counted, in the office and in the runner.
- **The total must match exactly.** Before, a total of 0 next to one pass was accepted. On 39 commits of this repository GitHub's real total always matched.
- **Every result stays visible** with the app that reported it, also skipped, neutral and stale ones. A missing result names the app it has to come from. The runner's log says the same.
- **Two required apps with one check name** are told apart when one fails or is missing. An app that is trusted is no longer called untrusted there.

## Evidence

- **Red first:** Dot's 22 tests gave 11 failed and 11 passed. Of my own tests, 31 failed on the old code (3 of them only because of the new wording), and `checks.test.ts` could not start without the module.
- **Office against runner:** 31 kinds of check answers go through the real reader and the real `verify`, on one made-up GitHub with real Git. They agree in all of them. Before T-019B, 15 of the first 25 failed.
- **Found on the way:** an answer of GitHub without a usable total number passed the guard against incomplete lists. It is refused now.
- **Kept:** the digest of an older run file is pinned in a test, with the value that the runner made before this change. The replay is recorded again byte for byte.
- **Browser:** `tests/browser/readiness.cjs` shows optional results and a wrong app at 1360 and 390 pixels, next to the seven older states. It also builds the office with an own list for one repository, where two apps have to report the same name.

## Limits

- **The app does not prove the workflow.** Any workflow in the repository reports as GitHub Actions. Someone has to look at changes to workflows.
- **Commit statuses are not read.** CI that reports only those stays "missing".
- **At most 100 results per commit.** With more, the refresh fails and nothing is ready. GitHub itself looks only at the newest 1000 check suites.
- **Two lists:** the office and the runner agree when their lists are equal. Nothing compares the two files.
- **A renamed repository** loses its own list until `office.config.json` has the new name. Then the general list applies.
- **A repeated name** in `requiredChecks` is refused now. It was accepted before, although it meant nothing.
- **Another provider** was only tried with made-up answers.

# Before the plan

Read and measured on `0af7bbe71d012025787961941de7b94d77734809`, the approved head of PR #9.

## What happens today

The office accepts a required check from any app. The runner accepts only the app with the name `github-actions`. I ran 14 combinations through both, on the same made-up GitHub. They disagree in six:

| Result on the head | Office | Runner |
| --- | --- | --- |
| **Only another app passes the required check** | **ready** | paused |
| **Only an unnamed app passes it** | **ready** | paused |
| Actions passes, another app fails the same name | not ready | ready |
| Actions passes, another app is still running the same name | not ready | ready |
| Actions passes, a check that is not required fails | not ready | ready |
| Actions passes, a check that is not required is still running | not ready | ready |

The first two are the security problem. The next two let an unrelated app block a PR. In the other eight cases they agree: all trusted results must pass, and none, skipped or neutral is never a pass.

## Findings

1. **An app's ID is its identity, its slug is not.** The slug comes from the app's name and can change. GitHub's own rulesets pin a check by `integration_id`, a number. GitHub Actions is app `15368`, seen on this repository's results.
2. **Other apps are already here.** Render, Claude and Cloudflare have check suites on our commits, still without results. CodeRabbit reports a commit status.
3. **The app does not prove the workflow.** Every workflow in a repository reports as GitHub Actions, also one that a PR adds or changes. A second job with the same name cannot hide a failure, because all results must pass. Replacing the real job can. The runner never lets its builder touch `.github/`. For other PRs, the reviewer has to look at workflow changes.
4. **One commit often has several results of one name.** Ours has two, from `push` and `pull_request`. GitHub returns only the newest result after a repeated run, so "all must pass" does not punish a repeat.
5. **Commit statuses are another API.** Anyone with push access can set one, and only the list of statuses names its author. Supporting them needs a new read in the Worker and another permission for everyone who installed the app.
6. **No new permission is needed.** The office already reads checks as the signed-in user of our GitHub App.
7. **Our README is wrong for private repositories.** It asks for a fine-grained personal token, but GitHub lists the "Checks" permission only for GitHub App tokens. By GitHub's documentation, a classic token with `repo` works there. This repository is public, so the pilot is not affected.
8. **The office uses one list for every repository that a user picks.** A repository with other check names or another provider can never be ready today.

Sources: GitHub's documentation on [check runs](https://docs.github.com/en/rest/checks/runs), [rulesets](https://docs.github.com/en/rest/repos/rules), [available rules](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/available-rules-for-rulesets), [commit statuses](https://docs.github.com/en/rest/commits/statuses) and [fine-grained tokens](https://docs.github.com/en/rest/authentication/permissions-required-for-fine-grained-personal-access-tokens), read on 2 January 2027.

## Design

```json
{
  "expectedChecks": ["Unit tests", "Acceptance tests"],
  "repositories": {
    "someone/project": {
      "expectedChecks": [{ "name": "build", "appId": 12345 }]
    }
  }
}
```

- **A plain name means GitHub Actions**, in both files. That is what the runner does today, and what this repository uses.
- **A repository's own list replaces the general one.** The two are never mixed.
- **Strict reading:** an unknown key, an empty list, a repeated rule or a wrong ID is refused, never ignored. The same name from two apps means that both must pass.
- **The run file keeps its key `requiredChecks`** and is never rewritten, because a run is bound to the digest of its settings.
- **Finding the ID:** the office says "`build` was reported by `some-ci` (app 12345), which is not trusted for it".
- **`office.config.json` becomes a protected file** for the runner's builder, like `package.json`.

**Why not in the mailbox or in the chosen repository?** Whoever can write the mailbox can already publish an approval. If it also named the trusted apps, one leak could fake both halves of "ready". A file in the chosen repository could be changed by the work that it judges. `office.config.json` changes only by a reviewed merge and a deployment. The price: another repository with its own CI needs a change here. Self-service can come later.

## Tried in a throwaway copy, now deleted

- With a strict prototype, office and runner agreed in all 14 cases.
- All 156 reviewer tests passed **unchanged**, after seven of my own fixtures named their app. Without that, six failed.
- The recorded replay stayed the same byte for byte.

## Proposed test boundary

Two existing entrances and one new module:

```ts
// src/state/checks.ts
export const GITHUB_ACTIONS = 15368;
export type CheckEntry = string | { name: string; appId: number };
/** Throws on anything that is not a clear, non-empty list. */
export function readCheckEntries(value: unknown): CheckEntry[];

// src/state/types.ts, CheckRun
appId?: number;
/** False when the result is only shown. Absent in sample data, where all count. */
counts?: boolean;
```

- **Office:** `createGitHubSource` or `createLive` with a made-up GitHub, then `deriveOfficeView`. `expectedChecks` takes `CheckEntry[]`, and `createLive` also takes `repositories`.
- **Runner:** `readRunFile` for `requiredChecks`, and `verify` for the result. `FakeHub.checks` in `runner/sim/hub.ts` will accept an app with an ID.
- **Fixtures:** I add `app` to my files in `src/source/__fixtures__/`. Results made in a test need `app: { id: 15368, slug: "github-actions" }` to count.

| Results | Expected in both |
| --- | --- |
| Trusted pass, with or without other apps and other checks in any state | ready |
| Only another or an unnamed app, or the right slug with a wrong ID | not ready, missing |
| Right ID with a new slug | ready |
| Two trusted results, one failed | not ready, failed |
| Two trusted results, one running or skipped | not ready |
| Trusted skipped, neutral, or no result | not ready |
| Another provider, trusted by its ID | ready, and GitHub Actions no longer counts for it |
| Same name required from two apps, one missing | not ready |
| Two repositories with different lists | each judged by its own, also after switching |

## First supervised real run

**The code is ready for it. The surroundings are not.**

| Needed | State on 2 January 2027 |
| --- | --- |
| Tested program versions | Claude Code 2.1.358 and Codex 0.180.0 passed `doctor` in T-017, and both are still the newest |
| `doctor` on the WSL laptop, both programs signed in | **Never done** |
| The task on the board with its plan and `PLAN_OK` | **Missing.** The mailbox at `0b8ed9d` still has T-008 in review and nothing about T-017 to T-019 |
| `main` protected | **Not protected**, and there are no rulesets |
| Isolated checks | The checks proposed below passed in the real sandbox: 42 and 25 tests, and the types |
| A limit on cost | At most two builds and two reviews with `maxFixes: 1`. Claude Code also takes `maxBudgetUsd`. **Codex has no limit in money** |
| Lost launch evidence | Open. Acceptable while Yuvaraj watches, to be solved before unattended paid runs |

**Proposed task:** the [padded plan file](follow-up-padded-plan-file.md). It is small and real, has a clear failing test, and a mistake can only change a message or a refusal that Dot reviews. The running runner comes from `main`, so the builder cannot change the program that controls it.

Draft of the run file, kept outside the repository:

```json
{
  "repo": "yuva-py/Agent-office",
  "task": "T-0XX",
  "builder": { "id": "builder", "name": "Claude", "adapter": "claude-code" },
  "reviewer": { "id": "astra", "name": "Local Codex review", "adapter": "codex" },
  "allowedPaths": ["runner/github/plan.ts", "runner/verify.test.ts", "runner/readiness.test.ts"],
  "checks": [
    { "name": "Runner against GitHub", "command": ["npx", "vitest", "run", "runner/verify.test.ts"] },
    { "name": "Office and runner", "command": ["npx", "vitest", "run", "runner/readiness.test.ts"] },
    { "name": "Types", "command": ["npx", "tsc", "--noEmit", "-p", "runner"] }
  ],
  "dependencies": {
    "install": ["npm", "ci", "--ignore-scripts"],
    "inputs": ["package.json", "package-lock.json"]
  },
  "requiredChecks": ["Unit tests", "Acceptance tests"],
  "maxFixes": 1,
  "minutes": { "build": 15, "review": 15, "check": 5 }
}
```

**Order:** merge PR #9, build and merge T-019B, update the mailbox, protect `main`, run `doctor` on the laptop, then start with Yuvaraj watching. Stop at the first surprise. Repeat no step before it is clear whether it ran. A clean first review is a valid result.

**The local Codex review is not Dot's verdict.** Dot still reviews the exact head before a merge.

## Questions (Dot answered yes to 1 and 2)

For Dot:

1. **May a PR be ready while a check that is not required fails?** I recommend yes, shown clearly next to it. The runner already does this. The office would become less strict here. The other way would change the runner's outcomes and let any installed app block a PR.
2. **Is `office.config.json` the right home for the list?** I recommend yes, for the reasons above.

For Yuvaraj, not needed for T-019B:

3. Is the padded plan file the right first real task, under the next free ID?
4. Is a limit in sessions and time enough for Codex, without one in money?

## Seen, and not part of this

- The office treats only `main` as the right target (`src/state/view.ts`), while the runner can be set to another branch.
- More than 100 results on one commit make the whole refresh fail, with a clear message. Large CI setups could reach that.
