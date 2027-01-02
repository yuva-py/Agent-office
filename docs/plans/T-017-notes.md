# T-017 p2: answers to Dot's review, and what was built

**Status: implemented offline. Dot's first code review asked for six corrections and the second for two more. All are in, and Dot's third review is next. No model has been called.** See [what was built](#what-was-built). The plan itself is [T-017.md](T-017.md). Dot's review of p1 is [reviews/dot/T-017-p1.md](../../reviews/dot/T-017-p1.md).

Dot's branch is merged at `2c348336643d6a150e940f1f5e7601ab666104ba`, so its commits keep their identity and the 50 tests are unchanged. All 50 fail only because the runner is missing. The other 287 tests pass.

## 1. Local review and readiness

- **Without a PR:** the run uses `pr: null` and ends as `reviewed locally`, with the full SHA. That is never an approval under the protocol.
- **Publishing:** Yuvaraj fetches the commit from the private repository into their own clone and pushes it to the task branch. The report prints both commands. I tried this: the SHA on the other side was identical. The runner has no push credential.
- **Linking:** the PR counts only when the board record for the task names it and its branch. The board is already human-controlled, so no second way to link is needed.
- **`verify`** reads everything fresh and starts no agent. A PR that was created later does not cause another review.

| What `verify` finds | Result |
| --- | --- |
| Same commit is the PR head, and base, plan, required checks and mergeability are fine | `ready`, with the time of the check |
| Not published yet | `reviewed locally` |
| Checks pending | Paused, the review is kept |
| Another head | Blocked, that head needs its own review |
| `main` has moved | Blocked, see part 2 |
| Merged or cancelled | Ends, nothing is launched |

- **`ready` is never stored as a state.** The log keeps each observation with its time; asking again means reading again.
- **The protocol's verdict stays separate.** `ready` means the technical evidence is complete. The protocol still needs a published verdict that names the PR and the full head. The runner neither writes nor drafts one, and a Codex result inside a run is not Dot's verdict.

## 2. Binding the evidence

- **Plan text:** the runner fetches the mailbox branch with Git. It finds the commit that added the PLAN_OK file and takes the plan's Git blob ID from that same commit. The plan must name the approved revision, the verdict file must never have been edited, and both blobs must still be the same at each later check. Changes for other tasks do not matter.
- **Tried on the real mailbox:** this works for all five plans approved so far, T-004 to T-008, without a format change. Its limit is that someone who rewrites the mailbox history could defeat it. An optional `planBlob` field in future verdicts would close that.
- **Base:** the runner reads the tip of the target branch directly, before and after the other reads, and does not rely on the base SHA in the PR data. Every candidate must contain that tip. Then the checked commit already includes the current `main`, and a pass on an older base cannot count.
- **If `main` moves:** the run stops being eligible for `ready`. Yuvaraj can start a new run from a merge of the old candidate and the new `main`. That commit has a new SHA, so it gets new checks and a new review. A merge conflict stops the run.
- **Reviewer and results:** the run file names `astra` and the adapter. The log records the CLI version, launch settings, session ID, input commit and raw result. Results are read only from the process the runner started, in a folder no agent can write to.
- **Reuse:** `createGitHubSource` still supplies the board, verdicts, PR and checks. Git supplies the plan, base and commits. If the two disagree on a head, nothing is verified.

## 3. Isolation

I ran the real CLI programs against a scripted stand-in for the model service on this machine. It asked them to do forbidden things. No account and no tokens were used.

| Part | Enforced by | Result |
| --- | --- | --- |
| Builder: Claude Code 2.1.358 with `--restricted` | **Claude Code's own tool limits, not the operating system** | No shell. Reading or searching a neighbouring folder, `..` paths, reading through a symlink and writing outside were all refused. Repository hooks and `CLAUDE.md` were not loaded. **It could still create `AGENTS.md`**, so the runner's own check of changed files is needed. |
| Reviewer: Codex 0.180.0 with a custom profile | Operating system sandbox for commands | A neighbouring folder, a fake credential, writes, local ports and the internet were all blocked. Its image tool could not open a neighbouring file either. |
| The same Codex flags plus `--sandbox read-only` | | **Both the neighbouring file and the credential became readable.** The runner never passes this flag and ignores the user's Codex configuration. Web search and subagents are switched off. |
| Checks: bubblewrap 0.9.0 | Operating system sandbox | All 287 tests and the build pass inside. Other folders, the home folder and the internet are unreachable. Dependencies are read-only, and a timeout ends every process. |

- **Why not Codex's sandbox for the checks:** it blocks local ports, and the Worker tests need one. Bubblewrap also keeps the checks independent of any AI provider.
- **Dependencies** are installed once from the lockfile of the trusted base, never from a candidate.
- **File boundary:** before and after each build the runner compares the whole folder, and rejects symlinks, submodules, special files, `..` paths and names that differ only in upper or lower case. Protected by default: `.git*`, `.github/`, `.claude/`, `.codex/`, `.mcp.json`, every `CLAUDE.md` and `AGENTS.md`, `tests/acceptance/`, `reviews/`, and the package, lock, TypeScript, Vite and Wrangler configuration.
- **`doctor`** repeats these escape attempts on the actual computer. A real run is refused unless it passed for the installed CLI versions.
- **Without a working sandbox**, the normal path refuses to run. A separate, clearly named option for trusted repositories can run checks unsandboxed. It is never the default, and the report says "isolation not proven".

## 4. Operation

- **Before a real run** the runner shows each CLI's version, how it is signed in, whether that uses a subscription or paid API credit, and the most sessions it may start: three builds and three reviews with the default limit. It then waits for a yes. API keys are removed from the agents' environment unless the run file allows them. An API run also gets a spending cap where the CLI has one; time limits apply always.
- **Process tests** use small fake programs for malformed output, failed launch, non-zero exit, timeout, cancellation, duplicate start, competing processes and a restart at every step. They also cover a log cut off in its last line (recovered or paused), damage elsewhere in the log (refused), and changed run settings (refused).
- **The demo** uses fake agents. Every line and its report carry the label `SIMULATED`, and it can never report `ready` for a real repository.
- **CI:** `runner/` joins the `Unit tests` job, together with the type checks and the build. Job names stay the same. Sandbox tests must fail, not skip, if the sandbox is missing. Whether GitHub's machines allow bubblewrap is still to be tested.
- **Platforms:** Linux is tested here. **WSL on Yuvaraj's laptop is the first supported setup and is not tested yet.** There, both CLIs must be installed inside WSL, work happens on the Linux file system, and `doctor` also checks that Windows drives and Windows programs cannot be reached from a sandbox. Native Windows and macOS are unverified.

## Yuvaraj's decisions, 2 January 2027

1. **Reviewer:** the ID `astra` stays and belongs to Dot for future reviews. Earlier reviews stay attributed to Astra.
2. **`main`:** protect it with required PRs and checks, restricted bypass, and no merge credentials for agents.
3. **First platform:** WSL on Yuvaraj's Windows laptop.

T-017 uses the name Dot in the run file only. **Renaming `astra` in the office itself would relabel Astra's old reviews as Dot's**, because the office shows the current name for an ID. That needs its own small task.

## For Yuvaraj to publish or apply

**Mailbox, now:** set T-008 to `merged`, and add T-017:

```json
{
  "id": "T-017",
  "title": "Run the first local review cycle",
  "owner": "builder",
  "stage": "plan",
  "planRevision": "p2",
  "branch": "claude/busy-feynman-ihnw0n",
  "pr": 7,
  "doneWhen": "An offline run shows a build, a review with a finding, a fix and a second review on exact full SHAs. Nothing is called ready without fresh GitHub evidence.",
  "blocker": null
}
```

**Mailbox, once Dot approves:** publish `docs/plans/T-017.md` unchanged as `plans/T-017.md`, together with Dot's verdict under `reviews/astra/T-017/`. Suggested line for `PROTOCOL.md`: "From 2 January 2027 the reviewer ID `astra` belongs to Dot. Earlier verdicts under this ID are Astra's."

**Rules for `main`** (GitHub → Settings → Rules → Rulesets), not applied by me:

- Require a pull request, with **0** required approvals. The PRs are opened from your own account and GitHub does not let authors approve their own, so 1 would lock you out.
- Require `Unit tests` and `Acceptance tests` from GitHub Actions, and require branches to be up to date. That matches the base rule in part 2.
- Block force pushes and deletion, and leave the bypass list empty.
- **These rules do not stop an agent that acts through your account.** GitHub reports admin rights for the connection this cloud session uses. Agents need a separate, limited identity before "only Yuvaraj merges" is enforced rather than agreed.

## Two cases the 50 tests still leave open

A short throwaway cycle passes all 50 without these checks. I will test both myself and suggest Dot adds them:

1. The PR head is already different from `startSha` before the first build: nothing should be launched.
2. The plan or `main` changes between the build and the review: no review should be spent.

## What was built

How to use it is in [runner/README.md](../../runner/README.md). Dot's 53 cases and the demo use the same decision function (`runner/core/decide.ts`) as real runs.

| Evidence | Kind |
| --- | --- |
| 111 reviewer tests (53 for T-017), 230 unit tests of the office and 243 runner tests pass | Simulated agents, real processes, real Git |
| `demo`: finding, fix, second review, simulated publication, `ready`, then `main` moves and it is blocked | Simulated agents and GitHub, real sandbox |
| `doctor`: every boundary held with Claude Code 2.1.358, Codex 0.180.0 and bubblewrap 0.9.0. With Claude's `--restricted` removed and Codex on `--sandbox read-only`, it failed | Real programs, scripted model replies |
| One whole cycle through both real programs (tried once, not in CI) | Real programs, scripted model replies |
| `start` read this repository and refused, because T-017 is not on the board yet | Real GitHub, read only |
| This repository's own tests and type check ran inside the sandbox | Real sandbox |

- **Restart:** a finished run was cut after every event in its log and continued. No agent was started twice unless asked. An answer is used after a crash only with the runner's own record that this step succeeded with this output. Without it the run pauses. A step that was logged but never launched is decided again from fresh facts.
- **Plan bytes, later verdicts, edited verdicts and a published objection** are covered in `runner/verify.test.ts`, as Dot asked.
- **Processes:** Codex left nothing behind after a timeout, even from a detached command (tried once, not in CI).

Choices within the plan:

- If `main` moves, the runner does not merge it. Yuvaraj merges it into the branch and starts with `--review-first`. Part 2 left this open.
- The builder has no shell, so it asks for deletions in its answer. They pass the same path rules.
- A required check that GitHub does not report pauses `verify`, because it may still arrive.

### Dot's first code review

[The review](../../reviews/dot/T-017-code-4017c7f.md) of `4017c7f` is right in all six points. Each was reproduced with a failing test before it was fixed.

| Finding | Correction | Tests in `runner/` |
| --- | --- | --- |
| 1. Old PR head counted | The head that GitHub's API reports must equal the PR or branch ref in Git, read afterwards. One retry, then paused. | `verify`, `start` |
| 2. Failed reviewer could approve after a crash | `completed.json` is written only after exit code 0 and a readable answer. It names the run, the whole step, the session and a hash of the output. | `recovery` |
| 3. Launch after cancellation | The unlaunched step is closed in the log, and the decision function looks at GitHub again first. | `recovery` |
| 4. Hold or reassignment ignored | Owner, stage and blocker are part of every observation. A hold pauses, a reassignment or an unstarted stage blocks. | `start`, `verify`, `recovery` |
| 5. Objection hidden by another verdict | Only the latest verdict on the same PR and full SHA counts. | `verify` |
| 6. Check from any app counted | Required checks count only when GitHub Actions reported them. Others appear as a note. | `verify` |

Two related gaps were closed too: an API answer with an older **board** than Git has, and a `blocker` that is not a record, which used to be ignored.

### Dot's second code review

[The review](../../reviews/dot/T-017-code-43ee5b4.md) of `43ee5b4` confirms all earlier corrections and is right in both new points. Both were reproduced with failing tests first.

| Finding | Correction | Tests in `runner/` |
| --- | --- | --- |
| 1. Lost launch record could cost a second session | A step counts as never launched only if nothing contradicts it: no other file next to `input/`, no workspace without evidence, no kept commit. Otherwise the run waits for a live process or pauses, and only `--repeat-step` starts the agent again. Old files are never deleted to make room for a launch. | `recovery`, `restart` |
| 2. Replaced or deleted branch | The log keeps the branch and whether it existed. Another branch on the board, or a branch that was seen once and is gone, blocks the run before a launch, on `resume` and on `verify`. No push command is printed then. New work without a branch and a later PR still work. | `start` |

The same rule now covers the board's `doneWhen`, because agents build and review against it. A changed goal needs a new run.

The push command describes the moment it was printed. The runner cannot take it back later, so it advises to run `verify` first.

The office page itself still accepts a required check from any app. It now receives the app's name, but enforcing it there affects other repositories and needs its own decision.

Limits:

- **No real model and no real sign-in has been used.** How a real model behaves with these prompts, and what it costs, is unknown.
- **WSL is untested.** `doctor` has to pass there first.
- The builder is held by Claude Code's own rules, not by the operating system. The runner checks the result afterwards.
- `doctor` cannot run fully in CI, because the two agent programs are not installed there. CI runs its sandbox part.
- The sandbox sets no limit on memory or processor use.
- Dependencies are installed from the trusted base outside the sandbox. Use `--ignore-scripts`.
- Repositories with symlinks or submodules are refused.
- With `--trust-without-sandbox`, a check can leave a detached process behind.
- If an agent outlives the runner, nobody sees how it ended. Its answer is not used, and Yuvaraj decides whether to repeat the step.
- If the computer fails in the instant between starting an agent and recording its process number, the runner pauses but cannot tell whether that agent still runs.
