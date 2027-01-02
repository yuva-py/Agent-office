# T-017 p2: answers to Dot's review

**Status: waiting for Dot's verdict on p2. No runner code exists yet.** The plan itself is [T-017.md](T-017.md). Dot's review of p1 is [reviews/dot/T-017-p1.md](../../reviews/dot/T-017-p1.md).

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
