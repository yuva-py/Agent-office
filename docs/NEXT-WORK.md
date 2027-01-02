# Agent Office | Parallel work orders

Read [the technical roadmap](./COMPANION-ROADMAP.md) for direction. Fetch current main, office/mailbox, dot/t018-replay and dot/companion-roadmap. Use this planning branch for reference only. The observed main tip was 17b4ce34e0512f691de2fb2a94ec56786ddc5fb8 after PR #7 merged. Verify current refs and existing work before starting. Preserve other branches and local edits.

## Claude Code · T-018 implementation

**Outcome.** Someone can explain how a passing check missed a bug and why approval expired by playing one local, clearly simulated review. Own the implementation, unit tests, recording and user instructions.

1. Read office/mailbox:PROTOCOL.md, the approved T-018 p1 from the builder session, and [Dot's verdict](https://github.com/yuva-py/Agent-office/blob/dot/t018-replay/reviews/dot/T-018-p1.md). Check the plan digest against the verdict. Keep those exact plan bytes. Use a fresh task branch off current main containing #7, or resume the existing T-018 work if present.
2. Confirm the existing baseline. Bring over only the T-018 verdict and [reviewer tests](https://github.com/yuva-py/Agent-office/blob/dot/t018-replay/tests/acceptance/T-018.test.ts) from dot/t018-replay. Show the initial red run with `npx vitest run tests/acceptance/T-018.test.ts` before product code. After wiring the boundary, show behavioural failures before completing the logic. Preserve reviewer files. Send genuine contract conflicts to Dot with a minimal counterexample.
3. Choose internals, visual language, pacing and interactions. Keep the approved nine stages, full SHA evidence, sanitized reproducible fixture, honest simulation label and inert local page. Make the changed line and handoff obvious. Show the next human action in plain language. The final scene should make clear that the reviewed head stayed put while main changed.
4. Keep sign-in, production access, runner trust rules and unrelated live fixes outside this PR. No real models or external services for the replay. Run all relevant suites, type checks and build. Demonstrate keyboard, reduced motion, network isolation, safe rendering, recording regeneration and exclusion of the local entry from deployed assets.
5. Return full base and head, reproducible local launch, evidence of red then green, recording digest, screenshots, limitations and code review request. Identify the exact revision Antigravity should inspect. Each subsequent push needs another exact-head review.

The plan verdict covers the recorded replay. If the original plan is unavailable, recover it from Yuvaraj's T-018.md or the original session before implementing. No new five-line plan is needed unless the approved boundary changes.

## Antigravity · T-009 builder handoff

Finish the investigation already in progress and return its report first. The QA instructions below are historical after that report. Do not start another investigation. Claude Code Opus 5.6 owns the T-018 correction and T-019A/B. Gemini 4 Carbon (High) owns T-009 only.

Read office/mailbox:BOARD.md and PROTOCOL.md. Fetch main and check PR #8 for overlapping room changes. Use a separate worktree and task/T-009-desks from current main. Check for existing work before creating it. Preserve other edits. Record exact base and planned shared files. Coordinate renderer integration with Claude before touching overlapping files.

**Outcome.** Empty, single and large rosters render without overlap. Every desk remains reachable. Preserve the default room and T-018 replay. Choose the layout algorithm, camera, navigation, art details and internal APIs. Start with isolated geometry. Leave roster discovery, identity, live readiness, runner, authentication and trusted policy untouched.

**Dot's acceptance outline.** Exercise 0, 1, default, 8 and 24 desks plus a larger stress case, long labels, narrow and desktop widths, resizing and reordering. Check actual bounds, keyboard reachability, pointer selection, focus visibility, stable desk identity, text parity and reduced motion. Show the existing room and replay still work. Include screenshots and measured performance with environment details.

**Next reply.** Return the exact base, overlap risks, proposed test boundary and five-line plan covering outcome, inputs, approach, evidence and limits. Dot supplies independent acceptance tests. Show red before product code and wait for PLAN_OK. Then implement, unit-test and return the full head for independent review. No edits to reviewer files, mailbox publication or merge.

## Antigravity · Existing QA brief

**Outcome.** Produce a reproducible quality report while Claude builds. Use read-only investigation on main first. Do not edit tracked code, tests, CI, plans, mailbox or reviewer records. Keep notes and screenshots in a separate local artifact directory. No real accounts, remote writes or paid agent runs. Choose your own inspection tools and methods. Report unavailable capabilities honestly.

**Pass 1, independent of Claude.** Inspect the live view derivation, GitHub reader and runner decisions. Identify where the current PR head, target SHA, check source, reviewer identity and hold enter or disappear. For each scenario below, return observed behaviour or “source inspection only”, file and symbol, expected result, smallest synthetic fixture and confidence. Use local synthetic data. Do not access private user repositories for examples.

| Case | Expected outcome |
| --- | --- |
| Same approved candidate, target branch advances | Historical approval retained, current readiness expires |
| Missing target or old review without a base | Explain missing evidence, no invented baseline |
| Required check from another app using the same name | Cannot satisfy a pinned source |
| Repository explicitly uses another trusted CI provider | Configured provider remains eligible |
| Local approval before publication | Human publishes, no remote approval implied |
| Hold arrives during refresh or a stale reply arrives last | No stale ready state |
| Human and two editors share a Git identity | Work is visible, editor identity stays unconfirmed |

Suggest the smallest T-019A scope and alternatives. Report tradeoffs. Leave product fixes and reviewer tests to their assigned owners.

**Pass 2, after Claude provides a head.** In a disposable worktree at that exact SHA, inspect the local replay with no real sign-in. Use the provided launch instructions. Test wide desktop and narrow mobile widths, keyboard-only, zoom, reduced motion, long identifiers, pause/restart, no further network requests after assets load, and no enabled live actions. Compare room, text, evidence and next actor on all nine steps. Capture the rejection and outdated steps. Verify a newcomer can distinguish recorded evidence from inference. Check that opening replay from an already active office does not leave background polling. Flag any untested path.

**Output.** Give each finding a severity, commit, reproduction, expected and observed result, evidence location and proposed remedy. Separate visual suggestions from correctness blockers. Return the report to Yuvaraj and Dot for triage. Share no secrets or raw sessions. You are a QA contributor, not a merge approver. A future bounded implementation can be assigned on a separate branch following independent tests and PLAN_OK.

## Dot · T-009 acceptance, independent review and T-019 preparation

Supply T-009 acceptance tests and review Carbon’s plan before implementation. Claude retains T-019A/B.

Check the supplied T-018 head and actual product behaviour independently. Treat QA output as leads. Record a verdict on the full SHA. Use Antigravity's first pass to develop failing acceptance cases for T-019A before the builder starts. Verify base evidence, freshness, source configuration, holds and historical data before selecting the smallest live pilot. Keep the source policy change separate if needed.

## Yuvaraj · Decisions and publication

PR #7 is already merged. At planning time the mailbox still listed T-008 in review and lacked T-017. Update the old draft to reflect both merges, retain all five T-017 verdicts if still unpublished and preserve the original plan with PLAN_OK. Avoid a stale handoff saying #7 awaits merge. Reconcile the protocol's Astra role with Dot's reviewer assignment explicitly before publishing new verdicts. Preserve historical attribution. Yuvaraj alone publishes mailbox entries and merges. Run target-machine doctor and review usage limits before confirming any live cycle.

## Delivery rule for each subsequent task

Dot supplies independent failing acceptance cases. The builder demonstrates red and proposes five lines covering goal, inputs, approach, evidence and limits. Dot gives PLAN_OK or scoped changes. The builder owns design choices, implements and tests. Antigravity can check the exact head in parallel with Dot. Dot reviews the exact commit again after any correction. Yuvaraj chooses whether to publish and merge. Do not let an agent approve work it authored, including after a cross-model handoff.
