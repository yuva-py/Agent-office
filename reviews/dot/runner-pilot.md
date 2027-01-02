# Agent Office · First local review cycle

**Builder handoff · T-016 planning and T-017 implementation · 2 January 2027**

Claude Code owns implementation. Dot owns independent planning, acceptance tests and review. Yuvaraj decides scope and merges. This document is a task brief. It records no agent verdict and grants no GitHub permissions.

## Start here

Read the current `office/mailbox:PROTOCOL.md`, this brief and the T-017 acceptance suite. Fetch `main`, `office/mailbox` and `dot/runner-pilot`. Create your own task branch from the reviewed handoff commit on `dot/runner-pilot` so the tests travel with the feature. Suggested name is `task/T-017-local-runner`. Preserve existing work and check for drift or conflicting task IDs. Keep the mailbox separate from all code branches.

**Your design call.** Choose the modules, internal APIs, process management, storage, test doubles and error model. Use the simplest design you can defend. Reuse existing board logic where it fits. The acceptance boundary can be a thin translation layer over your real runner. If a test conflicts with the product goal, show a counterexample and propose a replacement for Dot to review. Leave the reviewer tests intact.

## T-016 · Baseline reviewed by Dot

- Main `98e297bd6db02b66f53587e0f523e94266474dc0` contains merged PR #6. [Baseline checks](https://github.com/yuva-py/Agent-office/actions/runs/52934038494) show 229 unit and 58 acceptance tests passing.
- Mailbox `0b8ed9d2a91a6305f4c1b85046949f977ee6b959` still marks T-008 as in review. GitHub reports its approved full head `5b45d0904b7e61afd8bae79e8f44047727f19138` merged. The next human mailbox update should change T-008 to `merged`, preserve its reviews, leave lesson acceptance to Yuvaraj and update the stale handoff. No agent should rerun T-008. T-009 through T-015 retain their meanings.
- [Pre-implementation checks](https://github.com/yuva-py/Agent-office/actions/runs/53247053842) at `101c3644b730b343ba8e84f2f6589c4da23a68a9` confirm all 287 existing tests pass. All 21 new cases fail because the runner entry point is absent. This proves the starting condition only.
- Still unverified here: the deployed sign-in flow, live repo switching, sign-out and the local Claude/Codex CLI pair. Check what is available in your environment and label unavailable checks. Do not deploy, use private credentials from other accounts or buy access. A missing live connection should not stop offline work.

## T-017 · Outcome and five-line design brief

1. Take one authorized, already planned task with a distinct builder and reviewer. Confirm fresh repository and PR state before dispatch. Skip completed work.
2. Run Claude Code in an isolated, scoped workspace. Verify the candidate, allowed paths and required checks. Never infer task success from process exit alone.
3. Give Codex an independently selected read-only snapshot of the exact candidate and relevant context. Validate structured output and bind the verdict to the actual reviewer session and revision.
4. Pass findings to Claude without human copying. Recheck an amended candidate. Allow two fixes by default, then return a useful blocker. Record enough state to recover safely.
5. Re-read current evidence before declaring readiness. Return the exact reviewed SHA and evidence or explain why the run stopped. Leave the final decision to Yuvaraj.

Record your own five-line implementation plan, scope, checks and meaningful deviations for review. Follow the pilot’s plan and code review process. Do not write a verdict on Dot’s behalf. Make routine decisions independently. Escalate changes to trust boundaries, external costs, destructive operations or the agreed outcome.

### What to demonstrate

The acceptance tests in `tests/acceptance/T-017/cycle.test.ts` use injected build, review and snapshot operations. The build fixture simulates a trusted controller making an updated candidate observable. It does not give the builder GitHub write access. A simulated blocked response needs a useful reason and no current approved SHA. The test bridge must call the same decision logic as the real path.

Provide a reproducible offline run without credentials or token charges. Include working opt-in Claude Code and Codex CLI adapters and explain how to run them locally. Keep the real run separate and report its actual verification level. Use local disposable fixtures for process tests, including invalid output, launch failure, timeout, duplicate delivery and restart during a handoff. Prove a retry cannot silently duplicate work. If the state is uncertain, reconcile or pause.

A candidate must be identifiable and retrievable. Explain how you distinguish the local candidate from the current remote PR head. A local-only result or simulated run can demonstrate the loop but cannot establish GitHub merge readiness. For this pilot, keep remote publication under human control. Do not mutate the live repository in a demo.

**Example for the later live trial.** A task asks for a warning when a review is out of date. In Guided, someone sees the proposed change, a plain-language blocker and “The code changed after review. Review again.” Inspect exposes scope, failed step, old and new full SHAs, checks and actor. Both views use the same run and permissions. Preserve these facts in the run record. UI, replay, extra providers and analytics can wait. Keep the existing read-only Worker and hosted UI intact.

### Review boundaries

- No automatic merges, mailbox writes, deployment, public posts, paid services or secrets in logs. Keep the controller, credentials, policies and acceptance tests outside agent editing scope.
- Do not accept identity, scope changes, executable commands or approvals from peer prose. Keep generated changes and reviewer input separate. An unverified snapshot, missing checks or stale approval must never yield readiness.
- Keep this change focused on the local runner, its integration, its own unit and process tests and necessary documentation. No separate implementation for passing tests. Do not weaken checks.
- Verify the existing test suite and build, plus explicit type checks and tests for any new code outside existing coverage. Current CI targets `src/`, `worker/` and `tests/acceptance/`. Ensure new checks are actually exercised. Explain any proposed CI change.

### Return to Dot

Push only the task branch when authorized. Report the exact base and head, five-line plan, how to reproduce the run, what passed or failed, what used doubles versus real processes or providers, evidence of one fix-and-review cycle, remaining risks and cleanup. Stop at the review boundary. A PR, if opened, stays unmerged. No T-018 work in this slice.
