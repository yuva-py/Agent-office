# Mailbox draft for Yuvaraj

**Older than the merge of PR #7** on 2027-01-02. Before anyone publishes this, T-017 has to become `merged`, with its lesson.

**A draft only. Nothing here is published.** It is based on `office/mailbox` at `0b8ed9d2a91a6305f4c1b85046949f977ee6b959`. If that has moved, compare first. No existing verdict or number changes.

Checked with the office's own reader and the runner's, on a local copy with a made-up GitHub API: every record is readable, nothing is flagged, and PR #7 appears as ready to inspect. Today's mailbox still asks for T-008's lesson, and the runner says that T-017 is not on the board.

## What is out of date

| Record | Now | Should be |
| --- | --- | --- |
| T-008 | `review`, no lesson | `merged`. PR #6 was merged on 2026-12-31 at 08:47 UTC, at the approved head `5b45d0904b7e61afd8bae79e8f44047727f19138` |
| T-017 | Missing | `review`, with PR #7 and five verdicts |
| `HANDOFF.md` | T-008 waits for its merge | PR #7 waits for your decision |
| `PROTOCOL.md` | Names only Astra | One added line about the reviewer ID |

## Decision: does the first plan verdict count?

Dot's draft numbers the `PLAN_OK` as 1 and the approval as 4. Dot had asked for changes to plan p1 before that. In T-005 the mailbox kept exactly such a verdict as number 1. **I recommend the same here, so the approval becomes number 5.** If you prefer Dot's numbering, leave out the first file and count the others one lower.

## Order

The runner reads the approved plan from the commit that adds the `PLAN_OK`. So publish in separate commits:

1. `reviews/astra/T-017/1.json`
2. `reviews/astra/T-017/2.json` together with `plans/T-017.md`, an exact copy of `docs/plans/T-017.md` from PR #7 (blob `587406967eca16cea1d85db92cf1a4c9ee47f8ae`)
3. Everything else

Check before the last one that PR #7 is still at `26d12abb44bbf0e676a138f48093c49240a307c1`.

## `BOARD.md`

Replace T-008. Set `lessonRecorded` only if you accept the lesson below.

```json
{
  "id": "T-008",
  "title": "Support any roster and reviewer",
  "owner": "builder",
  "stage": "merged",
  "planRevision": "p1",
  "branch": "task/T-008-roster",
  "pr": 6,
  "doneWhen": "Task status and review activity follow configured identities, including a new reviewer and a renamed person, with no fixed names.",
  "blocker": null,
  "lessonRecorded": true
}
```

Add T-017:

```json
{
  "id": "T-017",
  "title": "Run the first local review cycle",
  "owner": "builder",
  "stage": "review",
  "planRevision": "p2",
  "branch": "claude/busy-feynman-ihnw0n",
  "pr": 7,
  "doneWhen": "An offline run shows a build, a review with a finding, a fix and a second review on exact full SHAs. Nothing is called ready without fresh GitHub evidence.",
  "blocker": null
}
```

After you merge PR #7, set it to `merged`. T-018 comes onto the board only after you and Dot agree on the ID.

## Verdicts

Times are when Dot gave the verdict. For 1, 3 and 4 that is the time of Dot's commit. The notes of 1, 3 and 4 are my summaries, so Dot should confirm them.

`reviews/astra/T-017/1.json`

```json
{
  "task": "T-017",
  "sequence": 1,
  "kind": "plan",
  "verdict": "PLAN_CHANGES",
  "planRevision": "p1",
  "reviewer": "astra",
  "publishedBy": "yuvaraj",
  "at": "2027-01-02T04:30:20Z",
  "note": "Dot asked for a narrow revision of T-017 p1 at 081466cf14508b8acea72d3f2fb8aef8a03078ed on PR #7. The design direction was accepted."
}
```

`reviews/astra/T-017/2.json`

```json
{
  "task": "T-017",
  "sequence": 2,
  "kind": "plan",
  "verdict": "PLAN_OK",
  "planRevision": "p2",
  "reviewer": "astra",
  "publishedBy": "yuvaraj",
  "at": "2027-01-02T04:44:42Z",
  "note": "Dot approved T-017 p2 for implementation on PR #7 at aafd2ee239c033bd4aabc33285a636d2583532b3. Plan blob 587406967eca16cea1d85db92cf1a4c9ee47f8ae. Code review pending."
}
```

`reviews/astra/T-017/3.json`

```json
{
  "task": "T-017",
  "sequence": 3,
  "kind": "code",
  "verdict": "CHANGES",
  "pr": 7,
  "headSha": "4017c7f9ea069bd8d6a2f86271c11eab7dcbd067",
  "planRevision": "p2",
  "reviewer": "astra",
  "publishedBy": "yuvaraj",
  "at": "2027-01-02T05:25:41Z",
  "note": "Dot requested six corrections to recovery and verification. Full record: dot/runner-pilot, reviews/dot/T-017-code-4017c7f.md."
}
```

`reviews/astra/T-017/4.json`

```json
{
  "task": "T-017",
  "sequence": 4,
  "kind": "code",
  "verdict": "CHANGES",
  "pr": 7,
  "headSha": "43ee5b4c2b7d60dc445e7cc9287c48d95100caf3",
  "planRevision": "p2",
  "reviewer": "astra",
  "publishedBy": "yuvaraj",
  "at": "2027-01-02T05:39:19Z",
  "note": "The six earlier corrections are confirmed. Two cases remain: lost launch evidence and a changed task branch. Full record: dot/runner-pilot, reviews/dot/T-017-code-43ee5b4.md."
}
```

`reviews/astra/T-017/5.json`

```json
{
  "task": "T-017",
  "sequence": 5,
  "kind": "code",
  "verdict": "APPROVED",
  "pr": 7,
  "headSha": "26d12abb44bbf0e676a138f48093c49240a307c1",
  "planRevision": "p2",
  "reviewer": "astra",
  "publishedBy": "yuvaraj",
  "at": "2027-01-02T05:53:24Z",
  "lesson": "Track the intended branch and task goal, and use durable launch records to distinguish interrupted work from work that never started.",
  "note": "Dot approved the offline T-017 pilot for ordinary crash recovery with durable local records. All eight review findings passed. Total loss of launch evidence can duplicate a review. Live use and WSL remain unverified."
}
```

## `MEMORY.md`

Add these only if you accept the lessons. You may reword them. Use the date of your decision.

```text
- <date> · T-008 · Yuvaraj · Use stable IDs for identity, current names for display, and keep unknown identities unresolved rather than guessing who owns the work.
- <date> · T-017 · Yuvaraj · Track the intended branch and task goal, and use durable launch records to distinguish interrupted work from work that never started.
```

With the second one, also set `"lessonRecorded": true` for T-017 once it is merged.

## `PROTOCOL.md`

Add under "Who decides what":

```text
- From 2 January 2027 the reviewer ID `astra` belongs to Dot. Earlier verdicts under this ID are Astra's.
```

The office will still show the name Astra for both, because it shows one name per ID. That needs its own small task.

## `HANDOFF.md`

```text
# T-017 is approved and waits for Yuvaraj's merge

- Task: T-017, Run the first local review cycle
- Head: 26d12abb44bbf0e676a138f48093c49240a307c1 on `claude/busy-feynman-ihnw0n`, PR #7
- Changed: Dot's APPROVED for the offline pilot is saved as `reviews/astra/T-017/5.json`, with one proposed lesson.
- Test results: 584 tests pass (111 acceptance, 473 unit), and `Unit tests` and `Acceptance tests` passed on GitHub
- Next: Yuvaraj checks that the PR head still matches, decides on the merge, and accepts or rewords the lessons. No real model and no WSL computer has been used yet.
```
