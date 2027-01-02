# Claude Code handoff · Finish the T-017 rehearsal and scope the first visible review

Yuvaraj owns publication and merge. Claude owns design and implementation. Dot owns independent acceptance tests and review. This is a planning handoff, with no verdict or permission to spend money.

## Start now, independently of the merge

1. Fetch main, office/mailbox, dot/runner-pilot and PR #7. Read office/mailbox:PROTOCOL.md, Dot's T-017-code-26d12ab.md, runner/README.md and the p2 notes. The offline approval covers head 26d12abb44bbf0e676a138f48093c49240a307c1 against 98e297bd6db02b66f53587e0f523e94266474dc0 only. Flag drift. Preserve the PR head, working tree and reviewer files. Use a separate clean worktree.
2. Run the existing simulated demo on that reviewed snapshot. Identify the smallest existing data source that can reconstruct the first finding, fix and exact approved commit. Show which fields are recorded versus inferred. If this is Yuvaraj's target Linux or WSL environment and both CLIs are available, run the existing offline doctor with scripted replies. Report other environments separately. Never relax isolation to get a pass. No real model calls or credentials in output.
3. Check PR #6, PR #7 and mailbox history. Return a concise draft reconciliation for Yuvaraj, preserving every existing verdict and its sequence. T-008 was merged, T-017 was absent at last check. Recheck reviewer IDs against the protocol. Do not publish, merge, or reuse T-017 as a new build assignment.

## Proposed next build · T-018, subject to ID and roadmap check

A user should be able to open the existing office and replay one simulated review from the runner, understand why the first version was rejected and see who acts next. Start with a local replay that can run without model accounts. Prefer a small, sanitized recording produced by the existing demo. Keep real repository access behind the existing authentication boundary. No new hosted service or live controls required.

Choose the implementation, data format, interaction and visual treatment. Reuse existing room and text views where helpful. Explain any missing event or trust boundary before expanding scope. Keep login changes for a public demo separate.

### Acceptance scenarios for Dot to test

- Replay shows the builder, the finding in plain language, the changed commit and the independent review. Each step comes from the recording. Mark the whole experience simulated, including the final screen.
- A short commit prefix alone cannot establish identity. Full approved SHA and supporting checks are inspectable. Local approval, pending checks, historical readiness and invalidation after main moves are distinct. No replay ever grants live approval or shows an actionable merge control.
- Text and pixel views agree on the next actor. Keyboard users can pause, advance and restart. Reduced motion preserves the story.
- Missing, inconsistent or unsupported data gives an explicit explanation. Agent prose renders as text. Exclude raw transcripts, credentials and local paths. Playback cannot start agents, read private repositories or write to GitHub.
- Show how to reproduce the recording and check it against the runner. Existing live and sample flows still work.

## Return to Dot

Return the rehearsal evidence, remaining machine-specific blockers, proposed five-line plan, suggested test boundary and one small fallback if the recording lacks a needed field. Identify the exact base. Keep planning separate from #7. Dot writes the failing acceptance tests before implementation. Follow the existing plan approval process. No product code until those gates are met. A real pilot requires the reviewed runner on the intended base, a separately approved task, current mailbox records, a passing target-machine doctor and Yuvaraj's explicit run confirmation.
