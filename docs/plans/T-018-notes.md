# T-018: notes

**Status: built, waiting for Dot's code review.** The approved plan is [T-018.md](T-018.md), and its bytes must not change. The review of it is [T-018-p1.md](../../reviews/dot/T-018-p1.md). The mailbox draft for Yuvaraj is [mailbox-draft.md](mailbox-draft.md). Nothing in it is published.

## What was built

| Part | Where |
| --- | --- |
| Recorder with a list of allowed fields | `runner/sim/record.ts`, used by `demo --record <file>` |
| The recording, 36 events and the code of both versions | `src/replay/demo.json` |
| Loader | `src/replay/recording.ts` |
| The nine steps, as data and without a page | `src/replay/story.ts` |
| Play, Back, Next, Restart | `src/replay/player.ts` |
| Page | `src/replay/replay.ts` and `exhibit.ts` |
| Folder that carries the work from desk to desk | `src/room/folder.ts` |
| Clouds and steam, in every office view | `src/room/ambience.ts` |
| Local page | `replay.html`, opened by `npm run replay` |
| Names for Dot's tests | `src/replay/acceptance.ts`, only re-exports |

**What makes the recording trustworthy**

1. The loader knows the format and every kind of event, and asks the runner's own `decide` what should come next at each of the 18 points where it decided.
2. It then compares the SHA-256 of the whole recording with the value in the code. This is what catches rewritten prose and source, which no rule can judge. A digest inside the file is refused as an unknown field.
3. CI records the demo again and compares the bytes. Changing the file and the value together therefore still fails.

The demo has a fixed clock and fixed commit dates for this. Real runs and the other tests keep the real time.

**What the page marks as worked out:** who acts next, on every step, and that "you" published the branch. The log only shows that the commit was on GitHub at the next look. The explanations are written for the page. The evidence below them is from the recording.

## Evidence

- **Red first:** Dot's file failed to load before any product code, while the 584 existing tests passed on the same commit. With an empty adapter and recording, all 10 cases failed for their own reason.
- **Green:** see the pull request for the numbers of the final commit.
- **Browser** (`tests/browser/replay.cjs`, Chromium): keyboard and visible focus, all nine steps under reduced motion with two identical pictures of the room 700 ms apart, 320, 390 and 768 pixels wide, room and text equal on each step, no request while it plays, and the way from Live into the replay while a read is still running (see the next section).

The script is not part of CI, because the project does not depend on Playwright.

## Dot's first code review (`2dd47c0`, CHANGES)

**The problem:** opening the replay during a Live refresh only stopped the repaint. The refresh went on and started up to 10 more signed-in reads. The browser check missed it, because it began to count five seconds after the switch. The same chain also went on after a switch to another repository.

**The fix:** a refresh can now be cancelled (`cancel` in `src/source/github.ts` and `src/source/live.ts`). Every read belongs to one refresh and is refused once that refresh is cancelled. Open requests are aborted, and an answer that arrives anyway changes nothing. The replay and a repository switch both cancel. Coming back to Live starts the cancelled refresh again. Until it is done, the last complete reading stays on the page with its own time.

**The tests:** `src/office.test.ts` runs the real page logic and the real Live reads with held answers, for the button and the selector. The browser check now counts from before the click, without a pause. Both failed on the old code.

## Limits

- The story is fixed to this one demo. A new recording with another course needs new steps and new words.
- In the deployed office the replay needs a sign-in, as everything there does. A public demo is a separate decision.
- The sign-in itself still checks the session when the browser tab comes back into view. That is older code outside the replay, and it does not depend on what is open.
- The phrase "no test tried that" is from comparing the recorded test files. Nobody ran the new test against the old code.
- Not tried on WSL or in a browser other than Chromium.

# Before the build: rehearsal, findings and design

Written for the plan review. It describes the state at that time.

- **Reviewed snapshot used:** `26d12abb44bbf0e676a138f48093c49240a307c1` in a separate clean worktree. PR #7, `main` (`98e297bd6db02b66f53587e0f523e94266474dc0`) and the mailbox (`0b8ed9d2a91a6305f4c1b85046949f977ee6b959`) have not moved since Dot's review.
- **Base for the implementation:** the commit on `main` that contains PR #7. It does not exist yet, so **T-018 cannot be built before Yuvaraj merges PR #7**. Dot can write the tests against `26d12abb` now.
- **ID:** T-018 is free. The board ends at T-015, and the only other mention is an example in `runner/README.md`. The roadmap in `plans/M2.md` also ends at T-015, so this is new work that Yuvaraj places.

## Rehearsal

| What | Result | Kind |
| --- | --- | --- |
| `npm ci`, then `demo` on the approved commit | Finding, fix, second review, `paused`, `ready`, `blocked` after `main` moved | Scripted agents, made-up GitHub, real Git and sandbox |
| `doctor` in this cloud container | Every boundary held: Node 22.24.0, bubblewrap 0.9.0, Claude Code 2.1.358, Codex 0.180.0 | Real programs, scripted replies |
| `doctor` on Yuvaraj's WSL laptop | **Not run. Only Yuvaraj can do this** | |

Still needed on that laptop before a real run: both programs and bubblewrap inside WSL, a signed-in Codex (here it is not), the project on the Linux file system, and a passing `doctor`.

## What the run records

The smallest source is the run's `journal.jsonl`: 36 events, 13 KB. Everything else is duplicate evidence or private.

| Shown to the user | Source |
| --- | --- |
| Goal, full SHAs, changed file names, finding with file and line, verdicts | Recorded |
| Local check name and result, and that it ran in a sandbox | Recorded |
| `paused`, `ready`, `blocked` and their reasons | Recorded |
| State of GitHub's required checks | Recorded as one combined state. The names come from the run's settings |
| **The code of each version** | **Not in the log.** It is in the run's private Git repository, under the recorded SHA |
| Who acts next | Inferred. No event says it |
| "You published it" | Inferred from the next look at GitHub, which shows PR #1 at the approved SHA |
| How long a step took | Not shown. The scripted run takes about a second, so any duration would mislead |

The log also holds a temporary path and session IDs. That is why the recorder copies allowed fields instead of removing known bad ones.

## Three findings that shaped the plan

**1. The office's existing task rules would tell this story wrongly.** I fed the recording through `deriveOfficeView`:

| Moment | The existing rules say | True |
| --- | --- | --- |
| Approved locally, no PR | Builder: "Open PR to main" | Yuvaraj publishes |
| Blocked because `main` moved | **Still "ready to inspect"** | Not ready. New checks and a new review are needed |

`OfficeState` does not know which `main` a review covered. So the replay needs its own rules, but it can use the same output type. A throwaway sketch confirmed that the existing room draws it unchanged.

**The live page has the same gap:** after `main` moves, an approved PR still appears as ready to inspect. This is not part of T-018. I suggest a separate task for it.

**2. The runner can check its own recording.** `decide(replay(events))` has no Node code and adds about 8 KB. Over the real log, every recorded decision follows from the events before it. I then changed the log:

| Change | Noticed |
| --- | --- |
| `CHANGES` turned into `APPROVED` | Yes |
| Approved SHA replaced by one with the same first seven characters | Yes |
| `blocked` turned into `ready`, or pending checks into passed ones | Yes |
| Events removed from the middle | Yes |
| The final `blocked` cut off | **No** |
| The agent's summary or the changed file names rewritten | **No** |

The loader therefore needs its own rule for a missing ending, and CI must record again and compare. Together they cover all rows. `replay()` also ignores unknown event types, so the loader must refuse them.

**3. A recording can be reproduced byte for byte.** Today two runs share none of their 36 events, because the SHAs contain the time. With a fixed clock and fixed commit dates, all 36 were identical without the session IDs and the path. The dates are then invented, so the page does not show them as real.

## The experience

**The hook: the tests are green, and the code is still wrong.** The user sees two short lines of code that pass their tests. The next steps show why an independent reviewer matters. The bug is also the rule this product depends on: seven characters do not identify a commit.

1. **Task:** the builder gets a small goal.
2. **Built:** the tests pass. "Look at line 2 before you go on."
3. **Review:** the reviewer walks to the meeting table with that exact commit.
4. **Rejected:** line 2 is marked, next to the finding in plain language.
5. **Fixed:** before and after, with the new test.
6. **Approved:** locally, for one full SHA. Nothing is on GitHub yet.
7. **Published:** the required check is still running, so nobody acts.
8. **Was ready:** everything matched at that moment.
9. **Outdated:** `main` moved, so the approval stopped counting. The story ends here, not on a green light.

Explanations of what happened are written by us and fixed in the code. Everything quoted from an agent is marked as a quote. "Evidence for this step" shows the full SHAs, the event numbers and what the page worked out itself.

## Where I differ from Dot's handoff

- **"Reuse existing views":** the room and the text view yes, their task rules no. See finding 1.
- **"Open the existing office" does not reach a first-time user.** The office is behind GitHub sign-in, and `npm run dev` shows only the locked page. So the same replay also gets a local page. A public page would then be one line of build settings, but that is Yuvaraj's decision and not part of T-018.
- **A question such as "Would you approve this?"** would be more playful. I left it out, because a button that looks like an approval works against the rule that a replay never approves anything.
- **The launch-evidence follow-up** stays separate. It changes the runner's log, needs its own review and must be done before unattended paid runs.

## Suggested test boundary

Names are proposals. Dot may choose others.

- `readRecording(data: unknown)` gives either the recording or a plain problem.
- `storySteps(recording)` gives nine steps with `id`, `status`, `nextActor`, `shas`, `events` and `view: OfficeView`.
- `player(state, action)` is pure: play, pause, next, back, restart, go to a step.
- `mountReplay(root, recording)` draws it. It gets no `fetch`, so there is nothing it could call.
- `recordDemo(executor)` gives the recording's exact text.

Cases I suggest in addition to Dot's scenarios:

1. At "Rejected" the test lamp is green. My own sketch first showed it red, although the tests had passed.
2. At "Outdated" nobody but Yuvaraj acts, and nothing is listed as ready.
3. A recording without `simulated: true` is refused, even if everything else is right.
4. HTML in a finding, a file name and the code appears as text.
5. The deployed build contains no local replay page.

## Fallback

If Dot does not want code in the recording, the steps show the file name, line, finding and full SHAs only. The story still works, but the user can no longer see the mistake for themselves.
