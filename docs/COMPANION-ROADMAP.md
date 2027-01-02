# Agent Office | Technical roadmap

**Keep your editor. See what changed, what the evidence supports and what still needs your decision.**

2 January 2027 · Planning baseline [17b4ce3](https://github.com/yuva-py/Agent-office/commit/17b4ce34e0512f691de2fb2a94ec56786ddc5fb8) · [Immediate work orders](./NEXT-WORK.md)

Yuvaraj sets direction and merges. This document sets technical priorities. It grants no execution or publishing permissions. T-018 has an offline plan verdict. Later IDs are proposed and must be checked against the mailbox before assignment.

## The first useful experience

A developer keeps working in Cursor, Claude Code, Antigravity, Copilot, Codex or a terminal. They open a trusted local repo in Agent Office and select a change. No migration, mailbox, provider login or second model is required for local inspection. GitHub sign-in is for authorized remote data. Managed runs retain the plan and mailbox requirements.

1. The office shows a desk for the work. A local commit proves a change exists. It cannot identify the editor or the model on a shared account. Label unattributed work by branch or PR. Allow the user to confirm or correct labels. Never turn guesses into permissions.
2. A commit mentioning a fix suggests a claim. The user or a trusted task record identifies a specific behaviour, baseline, candidate and test. Claims from prose carry no commands or authority.
3. In a trusted project, opt into bounded automatic checks for eligible changes. Otherwise offer a preview. Coalesce rapid pushes. For a selected fix, show the same test failing for the expected reason before and passing after. Say what remains unknown.
4. If configured, a separate reviewer receives the minimum permitted evidence and diff. A conflicting verdict opens a decision card with both positions and a proposed check. A missing review remains visible.
5. The user can request changes, pin a behaviour or open the exact PR on GitHub for a human merge. A watched editor gets a local draft or export. Managed agents can receive structured feedback. Keep the GitHub reader read-only. Never represent an unsent message as delivered.

**Demo scenario.** Two different commits share seven leading characters. An old check wrongly accepts the second. Show green existing tests, the review finding, a new regression test, the corrected comparison and the effect of a subsequent base change. T-018 only shows recorded events. Add the red-to-green claim only when the verifier actually runs it. Label reenactments, real model work and human actions separately.

## Capability-aware task assignment

These are project preferences. Confirm the actual selected model for each run. Start with manual assignment today. Build a recommendation preview with T-022 and enforce reassignment rules with T-024.

| Builder | Scope |
| --- | --- |
| Claude Code Opus 5.6 | Own T-018 corrections, T-019A/B, T-020, enforcement for T-023, T-024 recovery and all sensitive execution, evidence, identity and permission boundaries. |
| Antigravity Gemini 4 Carbon (High) | Own T-009 layout and later bounded watcher and dashboard features. Escalate trusted execution and access decisions to Opus 5.6. |
| Antigravity Gemini 4 Neon | UI interactions, roster tools, comparisons and responsive views. |
| Antigravity Opus 5.5 | Scoped refactors, integration helpers and test fixtures. |
| Antigravity Sonnet 5.5 | Routine edits, onboarding, documentation and small unit tests. |

Filter by owner restrictions, risk, capability, permissions and independence first. Rank eligible choices by complexity, context, comparable verified results, time and known quota or cost. Explain the recommendation and unknowns. Keep the user's override explicit and logged. Dot owns independent acceptance and exact-head review. Yuvaraj controls publication and merge.

Acceptance cases include an unavailable preferred model, exhausted quota mid-step, missing usage data, a builder proposed as reviewer and a UI task expanding into trusted policy. Pause critical work on a safe checkpoint when possible. Never silently downgrade, repeat uncertain work or let a contributor approve their own change. Require explicit human authorization to change critical ownership.

## Build sequence and exit criteria

| Order | Deliverable and lead | Exit test |
| --- | --- | --- |
| T-017 | Merged offline runner | PR #7 merged. Reconcile T-008 and T-017 history before relying on the board. WSL and a signed-in cycle remain unverified. |
| T-018 | Claude builds the offline replay. Antigravity checks the experience. | Nine inert steps, reproducible sanitized recording, keyboard and reduced motion, honest ending after the base moves. Preserve the approved scope. |
| T-009 parallel | Antigravity Carbon owns layout after its current investigation | Empty, single and large rosters fit without overlap. Every desk remains reachable. Preserve replay. |
| T-019A | Claude fixes readiness consistency. Dot supplies independent cases. | For a tracked review, advancing main invalidates readiness with the candidate unchanged. Missing base evidence stays unknown. Separate historical approval from current eligibility. |
| T-019B | Trusted check sources and first supervised live pilot | Exercise one bounded real change, ideally 019A if the machine and protocol are ready. Otherwise use 019B. A same-name check from another app cannot satisfy a configured source. Keep other repos configurable. |
| T-020 | Claude builds proof of fix v1. Antigravity reproduces outcomes independently. | One JS/TS Vitest regression, two isolated snapshots, explicit claim receipt, stable pass/fail/inconclusive cases. No model required to reproduce the comparison. |
| T-021 | Local watch and PR intake, using T-009 and incorporating T-010 to T-012 | An external editor commit appears without a plugin. Repeated observations stay one work item. Unknown authors remain unknown. Close/reopen, force-push and offline recovery are tested. |
| T-022 | Evidence view, independent review and human decisions | Walk from a watched commit to a receipt, send-back draft or managed reply, disagreement and precise GitHub handoff. Model calls obey budgets. Plain and technical views agree. |
| T-023 | Keep This v1 | Pin a behavioural test and its approved baseline. A later violation blocks office readiness until fixed or explicitly re-approved. A file touch alone asks for comparison. |
| T-024 | Portable checkpoints, welcome-back summary and open format v0 | A second eligible builder resumes from a verified checkpoint after a limit without replaying a completed operation. Show decisions, drift and the next action. |
| T-025 | Distribution and launch | A fresh user tries a credential-free demo and inspects a repo with one documented setup command. Publish a short clip, README and opt-in redacted receipts after the evidence and privacy checks below. |

Start the public demo and README preparation after T-018. Ship a preview after T-022 if the first-use tests pass. T-023 and T-024 need not delay a preview. Do not promise an install command before testing a packaged release.

### First pilot

Use Linux or the target WSL Linux filesystem, both CLIs signed in, passing doctor on that machine and explicit cost confirmation. Run with one builder, one separate reviewer, one allowed fix attempt and a time limit. Check the trusted plan, allowed paths, current base and mailbox first. Use no production data or deployment permissions. Keep a local redacted record of versions, actual attempts, time, reported usage, interruptions, checks and exact SHAs. A clean first review is valid. Never manufacture a finding. If a step may have run, reconcile before repeating it. Human publication and merge stay separate. Fix lost-launch evidence risks before unattended paid use.

## Technical design

**Observation.** A local process reads approved Git refs and worktrees. Start with bounded polling and refresh on demand. Reconcile on startup and after missed events. Use the existing authenticated reader for remote PRs. Bind a work item to repository, PR or task, branch, candidate and baseline. Correlate a pushed local commit with a PR without conflating distinct PRs sharing a SHA. Capture timestamps of observations, not invented working time. A desk can say “last commit 8 min ago” when actual activity is unknown.

**Adapters.** Keep observe, launch, resume, message, cost reporting and artifacts as separate capabilities. Begin with generic Git observation for every tool. Claude Code and Codex have existing managed adapters. Use Antigravity immediately as an independent operator. Before offering managed Antigravity, prove its installed version, unattended interface, output format, authentication, isolation, cancellation, recovery and usage reporting with disposable fixtures. Unsupported operations stay disabled. Never scrape an editor or type into a private session.

**State.** Extend the existing local run journal and pure decision logic. A rebuildable index is optional. Keep working evidence private under the local office home. The mailbox contains only authorized, sanitized summaries and immutable references for managed work. Git is the authority for commits, GitHub for current remote facts and the human for protected decisions. Display conflicts explicitly. No second editable source of approvals.

**Execution.** Keep watching read-only. Run checks only through a separately authorized controller with trusted fixed commands, isolated snapshots, controlled dependencies, no credentials, network denied by default and time, output and resource bounds. Treat tests, configs, filenames, diffs, model messages and PRs as untrusted. Never load executable policy from the candidate. If the required isolation is unavailable, offer inspection only. A remote fork, a commit message and a tool name cannot authorize execution or billing.

**Independence.** Record builder participants across handoffs. The controller assigns reviewer identity outside the workspace and checks it against all contributors. A shared Git identity, provider label or model assertion cannot establish independence. Missing provenance must be visible. Prevent self-approval and preserve unresolved objections. A local check, a provider verdict, GitHub readiness and human merge are separate facts. An office hold alone cannot enforce server-side GitHub policy.

**Cost and visibility.** Default to observation. Enable local checks per repo and paid reviews per explicit policy, with manual, selected-risk and every-eligible-change options. Deduplicate attempts by claim, full inputs and policy. Keep one active builder per task by default. Expose session, retry, concurrency and time caps. Show monetary caps only when enforceable. Show unknown usage as unknown. Report current operation, last evidence, retries, blockers and a safe pause. Never infer private reasoning.

## Proof of fix v1

Choose a trusted pre-fix snapshot, which may predate several commits. Record the full candidate separately from the target branch tip used for readiness. Extract only reviewed test inputs, including necessary fixtures. Run those identical inputs on both clean implementations under a common trusted toolchain. A test that cannot run on the old API needs an explicit compatible reproducer or an inconclusive result.

| Observed result | Receipt |
| --- | --- |
| Expected assertion fails before, then passes after, stable on repeat | Reproduced and fixed for this case |
| Passes on both | Test does not demonstrate the fix |
| Same expected failure on both | Still failing |
| Passes before and fails after | Possible regression |
| Wrong failure, discovery error, no tests, skip, timeout, dependency failure or inconsistent rerun | Inconclusive, with reason |
| Change to relevant evidence or policy | Stale for the new inputs, retain history |

Require actual test identity and assertion evidence. Exit codes alone are insufficient. Repeat both sides at least twice within budget for the initial pilot. Repetitions detect some instability and cannot guarantee absence of flakiness. Run existing checks separately. A narrow verified claim never overrides a failed suite or absent review.

**Minimum local receipt v1**

| Group | Fields |
| --- | --- |
| Identity | schema version, run ID, repo ID, task or PR, claim ID, behaviour and expected failure |
| Inputs | full baseline, candidate and target SHAs, test bundle digest, policy version, environment and dependency fingerprints |
| Observations | attempt IDs, selected tests, discovery counts, assertion outcomes, reasons, elapsed time, sanitized local artifact references |
| Decisions | verifier result, freshness, participant provenance, reviewer verdict and exact head, unresolved findings, next actor |
| Limits | missing evidence, measured usage if available, limitations and simulation flag |

Keep each attempt immutable. Recheck current head, target, trusted checks, assignment, plan, holds and objections immediately before showing readiness. A moved target can expire readiness while preserving the old experimental result. Keep raw logs, private paths, credentials and source out of exported receipts by default.

**Optional deep verification.** After v1, benchmark StrykerJS against a small set of changed functions with a hard time budget. Track killed, survived, invalid, timeout, uncovered and possible equivalent mutants separately. A surviving mutant prompts investigation. Avoid a universal mutation gate or a model honesty ranking. Compare verified cases, inconclusive results, confirmed findings, retries and measured cost with denominators by task type.

## Preservation and continuity

- A lock stores human intent, evidence, scope, tolerated variation, owner and version. Re-run affected locks, err on the side of checking when impact is unknown. Keep approvals for replacement baselines explicit and auditable. Add controlled screenshot comparisons later. Defer sound, motion and subjective creative judgements.
- A checkpoint records approved goals, decisions, constraints, full Git refs, saved uncommitted changes, completed operations, open questions, locks, evidence references and proposed next action. Capture after durable steps. On interruption distinguish in-flight, confirmed and unknown outcomes. A new provider gets only the minimum authorized context and freshly scoped rights. Verify workspace and locks, then reassign the independent reviewer if necessary.
- Generate a welcome-back summary from verified changes and discrepancies. Export versioned project state with optional previewed managed sections for AGENTS.md, CLAUDE.md and Gemini instructions. Never overwrite user instructions or promote peer prose to policy. Publish the schema after two adapters can round-trip a fixture.
- For parallelism, use isolated branches and worktrees, declared scope, overlap warnings and combined integration checks. Serialize conflicting writes and return conflicts for re-planning. Add symbol prediction only after measuring missed conflicts. No promises of conflict-free development.
- Park T-013 to T-015 until recurring failures justify an evaluated skill. Defer the marketplace, creative suite, infrastructure adviser and broad provider expansion. Keep deployment claims environment-specific and unverified without a direct check.

## Release evidence

Measure first-use time, manual handoffs, unexpected launches, stale approvals, false alarms, reproducible fixes, repeated work after interruption and time spent reviewing. Have five unfamiliar users try the preview. Aim for four to identify the rejected change and inspect a local receipt unaided within ten minutes. Investigate every accidental write, unexpected charge or false ready state before expanding rollout. Publish only consented, redacted results with sample size, environment and real versus simulated runs separated.
