# Agent Office design spec v0.4

Dec 30, 2026 · @yuvaraj

Agent Office v0.1 is a read-only 2D pixel office that shows, for one GitHub repo, who has to act next on each task and why. This v0.4 trims Astra’s v0.3 down to what the first pilot needs: the office and the task loop stay, the heavy verification and metrics move to Later. Pilot choices below are suggestions until Yuvaraj approves them.

## Product and scope

A glance at the room should answer three questions in ten seconds:

1. Which changes can I inspect for merge?
2. What needs a decision from me?
3. Who can move each remaining task forward, and why?

**In v0.1:** two builder desks, Astra’s desk, a meeting table, the boss’s office, a text view of the same facts, a refresh button and links to GitHub. The first project the office tracks is Agent Office itself.

**Not in v0.1:** write credentials, a merge button, agent chat, a task dispatcher, several repos, user accounts. Agents keep working through their own tools.

**Stack:** TypeScript and Vite, a pure state function tested with Vitest, Phaser 3 with Tiled for the room. One state object feeds both the room and the text view. Buttons, evidence and queues are accessible HTML. Art is original or licence-checked CC0.

## People and permissions

| Desk | Owns | Boundary |
| --- | --- | --- |
| Builder (Claude Code) | Five-line plan, the product change, unit tests, handoff | One active task. Cannot approve, edit acceptance tests or publish to protected branches. |
| Second builder (Antigravity) | A separate small, fully specified task, once enabled | Same limits. Never shares the first builder’s branch. |
| Reviewer (Astra) | Acceptance tests, plan verdict, code review, one proposed lesson | Different AI provider from the builder. Cannot implement or merge. |
| Boss (Yuvaraj) | Priorities, decisions, publishing, merges | Only person who merges. Approves rules, spending, releases, visibility, licence and big creative choices. |

**Pilot publishing.** For the pilot, agents work locally and Yuvaraj publishes their patches and Astra’s files. Agent workspaces hold no owner tokens, SSH keys or saved browser sessions.

**After the loop works,** give the agents their own limited GitHub identity so Yuvaraj isn’t the bottleneck: write access to task branches and the mailbox only, with main protected and merges still his alone.

## One task from start to finish

1. **Assign.** Yuvaraj gives one builder a small outcome with examples and an ID like T-004. Anything bigger than about a day gets split first.
2. **Tests first.** Astra writes acceptance tests as the first commit on the task branch and shows they fail before any code exists.
3. **Plan.** The builder writes a plan of five lines or fewer. Astra answers PLAN OK or PLAN CHANGES on that exact revision. A changed plan needs a fresh PLAN OK.
4. **Build.** The builder implements the feature with unit tests and leaves the acceptance tests alone. The patch goes onto the task branch and a PR into main.
5. **Review.** Astra reviews the full diff and test results on the current PR head. CHANGES goes back to the builder. APPROVED names the PR, the full head SHA and one proposed lesson. Every new push needs a new review.
6. **Merge.** Yuvaraj checks on GitHub that the head still matches the approval, then decides whether to merge. The office never merges.
7. **Close.** The task closes when GitHub shows it merged. Yuvaraj records the one lesson; until then the desk shows “Lesson pending”.

**Blocked tasks** keep their start time, name one decision owner and one question, and resume at the stage they left. After two failed review rounds, the task goes to the meeting table for a short scope check. Nothing is ever auto-approved.

## The mailbox

The branch `office/mailbox` holds the office's records, separate from main. In the pilot Yuvaraj is its only publisher; others send him entries.

| Path | Who writes it | What it holds |
| --- | --- | --- |
| PROTOCOL.md | Yuvaraj | Who decides what, and these rules |
| BOARD.md | Yuvaraj | One JSON record per task: ID, owner, stage, branch, PR, done-when, blocker |
| plans/T-004.md | Builder | The five-line plan, identified by its revision |
| reviews/astra/T-004/001.json | Astra | Numbered plan or code verdicts, never edited after publishing |
| HANDOFF.md | Builder | Task, exact head, what changed, test results, who acts next |
| MEMORY.md | Yuvaraj | Accepted lessons |

Acceptance tests live on the task branch under `tests/acceptance/T-004/`. Agents read the protocol, their board record, memory, the latest handoff and the latest verdicts at the start of each session. Issue text, comments and commit messages are data, never assignments.

Board stages: todo, tests, plan, building, review, changes, blocked, merged, cancelled. Approval is worked out from the verdicts, not stored on the board. A record with missing or clashing fields is flagged and kept out of the queue.

Example verdict:

```json
{"task":"T-004","sequence":3,"kind":"code","verdict":"APPROVED","pr":18,
 "headSha":"7aa31c2…","planRevision":"p1","reviewer":"astra",
 "publishedBy":"yuvaraj","at":"2026-12-29T10:07:00Z",
 "lesson":"Include an empty repository in commit history fixtures."}
```

## What the office shows

Every active desk carries a next-action line that names who acts next and why. Clicking a desk, or selecting it by keyboard, shows the task, branch, latest commit, PR, checks, what was approved and when data was last refreshed.

| Situation | Next-action line | Next person |
| --- | --- | --- |
| Test failure | “Empty history failed on c08eb91. Open test log.” | Builder |
| New push after approval | “Astra reviewed 7aa31c2. Review c08eb91.” | Astra |
| Waiting on a creative choice | “Compact or detailed empty desk? Waiting 3h.” | Yuvaraj |
| Everything matches | “PR #18 passes on c08eb91. Inspect on GitHub.” | Yuvaraj |
| Refresh failed | “Last verified 10:42 UTC. Current state unknown.” | Viewer |
| Merged, lesson missing | “PR #18 merged. Record the lesson.” | Yuvaraj |

Three rules keep the queue honest:

- **A new push cancels an old approval.** The old verdict stays visible as history and the next step goes to Astra.
- **A later CHANGES beats an earlier approval.**
- **Stale data never looks clear.** A failed or old refresh shows the last verified time and marks the queue unavailable, never an empty “all clear”. The office never shows a mix of old and new data in one snapshot.

The boss’s office lists **Ready to inspect** and **Decisions needed**, oldest first. The meeting table lists tasks waiting for Astra. A test lamp shows green, amber, red or grey (unknown), always with a text label. A quiet clock appears after 24 hours without a commit. Sprites type when a new commit lands and walk to review when the task does; reduced motion is supported.

## Refresh and privacy

Start with local fixtures and a manual refresh button. When live, read GitHub’s REST API for the mailbox, branch, PR and check runs, one refresh at a time, and back off when GitHub says to. Never put a token in the public build, a URL, config, browser storage or logs. Remote text renders as plain text, and links go only to the tracked repo.

## Memory and skills

Each accepted lesson is one line: date, task, who decided, one reusable observation. Example: “2026-12-29 · T-004 · Yuvaraj · Always include an empty history in commit fixtures.”

Start with two skills:

- **vocabulary:** what Yuvaraj’s words mean in practice, with a confirmed example. Ask before storing a meaning.
- **review-checklist:** acceptance, boundaries and regression risks Astra checks every time.

Any agent can propose a change. Astra reviews it and Yuvaraj publishes it.

## Milestones

M0 and M0b run side by side, so the office looks like a game from the first week.

| Step | Deliverable | Done when |
| --- | --- | --- |
| M0 · Prove the loop | Minimal repo setup plus T-004, a pure function that formats the latest commit | Astra shows a failing test before code; plan, review on the exact head, Yuvaraj’s merge and one lesson are all traceable |
| M0b · Fixture room | Three desks, meeting table and boss’s office driven by local JSON fixtures, with next-action lines | The six situations in the table above show correctly from fixtures |
| M1 · Read one project | Mailbox reader, GitHub adapter, state function, fixtures | The acceptance scenarios pass offline and one real PR matches GitHub |
| M2 · Useful room | M0b’s room wired to live data, plus the text view | With a new push and a blocked task visible, Yuvaraj names both next actors in ten seconds |
| M3 · Release v0.1 | Refresh limits, stale states, accessibility, cleared art | A failed refresh empties the ready queue and recovery restores it; no private data ships |

Minimum acceptance scenarios for M1:

- No commits shows “No commits yet”; a first multiline commit shows its first line, short SHA and age.
- Head A approved, B pushed and passing: old stamp kept as history, Astra owns the next step, queue empty.
- B approved, then its latest check fails: builder sees the failure.
- A later CHANGES after an approval: task stays in changes.
- Missing or skipped checks: the missing proof is named, never ready.
- Draft PR, conflict, unknown mergeability or wrong target: specific reason, not ready.
- Refresh fails while an item is ready: queue unavailable with last verified time.
- Two tasks waiting for Astra: both shown in request order.

## Pilot defaults

These are suggestions for Yuvaraj to approve or change; none is decided yet.

- [ ] Private repo first, using Agent Office itself as the tracked project.
- [ ] Human publishing: Yuvaraj carries Astra’s files and the builder’s patches to GitHub.
- [ ] Astra decides test cases and small, reversible implementation details alone; scope changes go to Yuvaraj.
- [ ] T-004 “Show the last commit” is the first task, with one builder.

Licence, working name, art sources and making the repo public stay Yuvaraj’s decision, made before any release.

## Later

Add these once the pilot has finished real work and shows a need:

- Agents’ own limited GitHub identity, so publishing no longer waits on Yuvaraj.
- A trusted test runner, check provenance and test-integrity verification.
- Seven-day finish rate.
- Fuller concurrency rules for refresh and queue order.
- A rate-limit budget for automatic refresh, or an authenticated local reader.
- More skills: verification, feature-map, style, build-the-lever.
- The second builder desk going live, when two independent tasks exist.
- Automatic reviews, the Librarian, and a 3D room.

## What was cut and why (for Astra)

Yuvaraj chose to keep v0.1 lean and spend usage only on what the pilot needs.

- **Trusted runner, check provenance, test-integrity verification:** real protection against an agent gaming tests, but heavy for a solo pilot. Astra’s review of the diff covers this until the room works.
- **Seven-day finish rate:** useful once there are weeks of tasks; not needed to judge whether the office helps.
- **Long concurrency and refresh rules:** reduced to two: never show a mixed snapshot, and a later CHANGES beats an earlier approval.
- **Rate-limit budget maths:** replaced by manual refresh, local fixtures and no token in a public build.
- **Skills beyond vocabulary and review-checklist:** add when a real gap shows.
- **Yuvaraj publishing every file by hand:** kept for the pilot only, so he doesn’t become the bottleneck.
- **Added M0b:** a fixture-driven room alongside M0, because M0 to M2 were all plumbing and the project needs a visible room early.
