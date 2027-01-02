# HANDOFF — Agent Office

## T-019B: Trusted check sources (code review)

Next: Dot reviews the corrections to the first code review. Then Yuvaraj decides about the merge.

- **Read first**: [docs/plans/T-019B-notes.md](docs/plans/T-019B-notes.md) for what was built, evidence, limits and the preparation of the first real run. Do not edit the approved plan [docs/plans/T-019B.md](docs/plans/T-019B.md).
- **Trust an app** by its numeric ID, never by its name or slug: in `office.config.json` for the office, in the run file for the runner. A plain check name means GitHub Actions.
- **A new rule about checks** belongs in `src/state/checks.ts`, with a case in `runner/readiness.test.ts`.
- **First real run**: not started, and only Yuvaraj decides. The proposed task is [the padded plan file](docs/plans/follow-up-padded-plan-file.md).
- **In parallel**: Antigravity Carbon works on T-018B, the rendering of the room.

---

## Earlier: T-019A (Live readiness consistency)

Merged in PR #9. Evidence and limits are in [docs/plans/T-019A-notes.md](docs/plans/T-019A-notes.md).

- **A new readiness rule** belongs in `src/state/readiness.ts`, with a case in `runner/readiness.test.ts`.
- **A code verdict needs `baseSha`**, the full commit of the target branch it covers. Without it a PR is never ready.
- **After every merge to `main`** all other open PRs take in `main` and get a new review.

---

## Earlier: T-018 (Replay of a simulated review)

Merged in PR #8.

- **See it**: `npm run replay`, or "Watch the replay" in the office.
- **Read first**: [docs/plans/T-018-notes.md](docs/plans/T-018-notes.md) for what was built, evidence and limits. Do not edit the approved plan [docs/plans/T-018.md](docs/plans/T-018.md).
- **The recording is fixed three times**: by the runner's rules, by `KNOWN_DIGEST` and by CI, which records it again. After a change to the demo, follow "Try it without any account" in [runner/README.md](runner/README.md).
- **The live office's task rules stay out of the story** (`src/replay/story.ts`). They read a mailbox, and the story has facts that no mailbox holds.
- **`OfficeView.handoff`** is the folder in the room. Only the replay sets it.
- **A Live refresh can be cancelled**: every read in `src/source/github.ts` takes its `run`. A new read must do the same.
- **Separate follow-ups, not started**: `doctor` on WSL, a signed-in pilot, a public demo, and a log entry before each agent start (before unattended paid runs).

---

## Earlier: T-017 (First local review runner)

Merged in PR #7. Next: Yuvaraj runs `doctor` in WSL and decides on a first real run.

- **Read first**: [runner/README.md](runner/README.md) for use and structure, then "What was built" in [docs/plans/T-017-notes.md](docs/plans/T-017-notes.md) for evidence and limits. The approved plan is [docs/plans/T-017.md](docs/plans/T-017.md). Do not edit it, its exact bytes were approved.
- **Branch**: `claude/busy-feynman-ihnw0n`, PR #7, with Dot's branch merged at `e78811e`.
- **The one decision function** is `runner/core/decide.ts`. It reads only the log. A new rule belongs there, with its fact added to `Observation`.
- **Nothing trusts an agent**: paths are checked after every build, the runner states what was reviewed, and results are parsed strictly in `runner/core/read.ts`.
- **Git and GitHub's API must agree** on the board, the base and the head before anything counts (`runner/github/observer.ts`).
- **Recovery needs proof**: only an empty trace means never launched, and only `completed.json` means it succeeded. Anything else pauses.
- **The run is tied to its branch and goal** on the board. A change of either needs a new run.
- **A new agent program** is one file in `runner/agents/` plus probes in `runner/setup/doctor.ts`. Without probes it cannot run.
- **Never pass `--sandbox` to Codex**: it silently replaces the stricter profile, and other folders become readable.
- **Decided by Yuvaraj**: the reviewer ID `astra` now belongs to Dot and old reviews stay Astra's; `main` gets protected; WSL is the first platform.
- **Waiting for Yuvaraj**: the mailbox entries and the rules for `main`, both written out in the notes.
- **Verified**: 584 tests pass (111 acceptance, 473 unit), with all type checks, the build, the demo and `doctor` with the real programs and scripted replies.
- **Not verified**: no model was called, and nothing has run on WSL yet.

---

## Earlier: T-008 (Support any roster and reviewer)

Merged in PR #6.

- **Team**: `GitHubConfig.team` is an optional list of `{ id, name, role }`, passed through `createLive` and kept in memory. `src/state/team.ts` holds the rules: unique lowercase IDs, exactly one reviewer, exactly one boss, any number of builders. A team that breaks them leaves Live unverified with the reason, and nothing is read.
- **No team set** means the pilot team: `builder`, `second-builder`, `astra` and `yuvaraj`. The app sets none yet, so it looks the same as before. The screen for it is T-011, saving it is T-012.
- **IDs decide, names are shown**: board owners, blocker owners, `reviews/<reviewer id>/` and the `reviewer` in a verdict are IDs. Blockers that use the four pilot names still work while those IDs are on the team.
- **A replaced reviewer**: only the current reviewer's folder is read, so older verdicts neither approve nor block. A task still in `changes` then says "Changes were requested", without naming anyone.
- **Blockers** show the owner's current name. An owner who is not on the team stays as written, marked "not on the team", and the task is flagged.
- **An unknown owner** is flagged. With a configured team the task is on no builder's desk, and the boss's office shows it when nothing else waits there. Without one it stays on the first builder's desk, as before.
- **Desks**: people's desks use their ID. `meeting-table` and `boss-office` are places and cannot be used as IDs. `desksById` can lack a person, so TypeScript asks for a check.
- **The room** seats people by role (`src/room/seats.ts`): the first two builders, the reviewer and the boss. Further builders have a desk button and a table row until T-009.
- **`waitingForAstra`** keeps its name in code only. The page shows the reviewer's name.
- **Verified**: 287 tests pass (58 acceptance, 229 unit), and both strict type checks, the build and a deploy dry run succeed. The built page was driven in Chromium with a stand-in for the Worker, once with the pilot team and once with five other people.
- **Not verified yet**: Live with the real GitHub through the deployed Worker.

---

## Earlier: T-007 (Authenticate all office reads)

Merged in PR #5.

- **Route**: `GET /auth/repos/<owner>/<repo>/<read>` (`worker/reads.ts`) allows six exact reads: branch ref, recursive tree, blob, commit, pull request and check runs. Anything else gets 404 before GitHub is contacted. A new kind of read must be added to that list.
- **Access**: checked at GitHub before every read, never cached. Only the list of the installation that belongs to the repository's owner is read, so a check usually costs 2 requests.
- **Cost**: each read is about 3 GitHub requests. The office's own board took 47 reads (about 141 requests) for a first refresh and 30 (about 90) for a repeat, out of 5,000 an hour.
- **Answers**: only the body, the quota and `retry-after` are passed on. Files are sent as `text/plain` with `nosniff`, so a file from a repository cannot run as a page here. Any rate limit gives 429, also during the access check.
- **Live** (`src/source/live.ts`) has one source for the chosen repository. Switching drops the old one, and its late answers are ignored. Without a choice nothing is read.
- **Lost access**: any 401 or 403 removes the tasks and cached files from memory at once. Reads run side by side, so a failed refresh waits for every open answer, and a denial outweighs other failures whichever came first.
- **No anonymous reads are left.** `owner` and `repo` are gone from `office.config.json`. `mailboxBranch` applies to every repository until T-012, and `expectedChecks` to every one without its own list (T-019B).
- **`src/office.ts` holds its own `document` and `window`**: Astra's picker test removes the fake page while the last answer is still being drawn.
- **Verified**: 245 tests pass (48 acceptance, 197 unit), and both strict type checks, the build and a deploy dry run succeed. The built page was driven in Chromium with a stand-in for the Worker.
- **Not verified yet**: Live with the real GitHub through the deployed Worker.

---

## Earlier: T-006 (List only selected repositories)

Merged in PR #4.

- **Route**: `GET /auth/repositories` (`worker/repositories.ts`) reads every installation and every page with the user's own token and returns `account`, `manageUrl` and full `owner/name` identifiers. The token stays in the Worker.
- **All or nothing**: 401 `signed-out`, 403 `revoked` or 502 `failed`, never a partial list. GitHub's 403 counts as a rate limit only with a zero quota, a `retry-after` header or a rate-limit message.
- **A 200 from GitHub is not trusted by itself**: every page must report the same `total_count`, exactly that many different rows must arrive, and each repository must be a valid `owner/name`. Anything else is 502 `failed`.
- **Request limit**: one lookup sends at most 50 GitHub requests, the free Worker limit. Needing more gives 502 with `reason: "too-large"`, which the page explains.
- **Suspended installations** carry `suspended: true`, keep their manage link and are not read, so other accounts stay usable.
- **Picker**: `deriveRepoPicker` decides everything shown; `src/source/repositories.ts` keeps the list and choice in memory and ignores answers from older checks; `src/ui/repoPicker.ts` only draws.
- **Saving the choice** is T-012.
- **App link**: `appSlug` in `office.config.json` is `cubicle-exe`. Change it if the GitHub App is renamed.
- **Verified**: 170 tests pass (27 acceptance, 143 unit), and both strict type checks, the build and a deploy dry run succeed. The built page was driven in Chromium through every picker state with a stand-in for the Worker.
- **Not verified yet**: install, adjust, suspend and revoke with the real GitHub, which needs the deployed Worker. That check also confirms that GitHub's real totals match its lists.
- **The Cloudflare check fails on task branches while preview builds are on**: the build passes, then `wrangler preview` stops because `wrangler.jsonc` has no `previews` block. Live counts that as a failed check. Deploys from `main` use another command.

---

## Earlier: T-005 (Require GitHub App sign-in)

Merged in PR #3.

- **Flow**: `GET /auth/login` issues a state and redirects to GitHub → GitHub returns to `/auth/callback`, which is the page itself → the page clears the address bar and posts the code and state to `/auth/exchange` → the Worker answers with the login name, the expiry and the session cookie.
- **Session**: there is no session store. The cookie holds the token, login and expiry sealed with AES-GCM, under a key derived from `GITHUB_CLIENT_SECRET`. Replacing that secret signs everyone out. Sessions last 8 hours; there is no refresh.
- **State**: one Durable Object per sign-in, kept for 10 minutes. It reads and deletes the state without an `await`, so only one request can use it. The state must also match the cookie of the browser that started.
- **Sign-out**: the Worker cancels the token at GitHub and clears the cookie. If GitHub does not confirm, the browser is still signed out and the page says so.
- **Several windows**: a sign-out is broadcast to every open office window (`src/gate.ts`), and each hides the office at once and then reloads. The visibility check stays as a second safeguard.
- **The lock covers the page only.** The room code loads after sign-in, but it is public code, and GitHub is still read anonymously until T-007.
- **Logs are off** in `wrangler.jsonc` on purpose, so sign-in requests are not recorded.
- **`worker/env.d.ts` is generated.** Run `npx wrangler types worker/env.d.ts --include-runtime=false` after changing `wrangler.jsonc`.
- **Running it locally**: `npm run dev` now shows only the locked page, because it has no Worker. A real sign-in works only on the deployed address, the one callback URL registered with GitHub.
- **Verified**: 105 tests pass (11 acceptance, 94 unit), and both strict type checks, the build and a deploy dry run succeed. The race test runs 10 rounds of 20 simultaneous exchanges against the real Durable Object in Cloudflare's local runtime; it failed every time when a 1 ms gap was put between the read and the delete. Chromium was driven through sign-in, cancel, reload, sign-out with two visible windows and expiry with a stand-in for GitHub.
- **Not verified yet**: a sign-in with the real GitHub, which needs the deployed Worker.

---

## Earlier: T-004 (Show the last commit)

Merged in PR #2.

- **Data**: `CommitInfo.author` is the commit's `author.name` from the `/git/commits/<sha>` answer that was already read, so a refresh costs no extra request. A missing name reads `Unknown author`.
- **Label**: `DeskView.lastCommitLabel` is worked out once per desk in `deriveOfficeView`, for example `c08eb91 — Fix the clock · Mira Chen · 15m ago`. The age runs from the commit time to `snapshotAt`, not the browser clock.
- **Other states**: `No commits yet` on a verified empty branch; `Unknown` after a failed refresh, or when a flagged record has no commit; `—` for a desk without a task.
- **Where it shows**: the "Latest commit" fact in the desk panel (also after a failed refresh) and a new "Latest commit" column in the text view.
- **Age and author come from different fields**: the name is the commit's author, the time is the committer date, as the quiet clock already used. They differ for rebased or squashed commits.
- **Verified**: 47 tests pass (4 acceptance, 43 unit), and the strict type check and the build succeed. The production build was checked in Chromium with all 4 sample states, not with live GitHub data.

---

## Earlier: M1 (Read one project)

Merged in PR #1.

## What was built in M1

- **`src/source/github.ts`**: anonymous, read-only GitHub REST source for the one public repo in `office.config.json`. It returns the same `OfficeState` the fixtures use.
- **One consistent snapshot**: resolve the mailbox branch to a commit and read every file from that commit → read heads → read commit and checks for those exact heads → re-check mailbox and heads. If anything moved, everything is discarded and retried once; a second move leaves the state unverified. Any failed or incomplete read fails the whole refresh.
- **UI**: a `Live: <owner>/<repo>` option in the sample-state dropdown, a Refresh button and a rate-limit note (live only). GitHub is read when Live is first chosen and on each Refresh click. No timers.
- **Rate limits**: after a 403/429 limit no request is sent until the time GitHub gives. A refresh costs about 11 requests for one task and about 6 when nothing changed, because files and commits (addressed by SHA) are kept in memory. Every task on the board costs requests, so remove closed tasks from `BOARD.md` before the 60 an hour run out.

## M0b bugs

1. **Fixed: empty side panel and text view on first load.** The room was updated before Phaser had booted, which threw and stopped the rest of the render. The scene now waits until it is ready, and the HTML renders before the room.
2. **NOT reproduced: purple diamonds next to the Meeting table row.** Chromium showed none in any fixture, at six viewport/zoom sizes, in dev or in the production build. The table contains only text and badges, and the one canvas stays inside its frame. Nothing was changed for this. A screenshot plus browser and OS is needed.
3. **Fixed: bubble above Astra's empty desk.** A desk bubble is hidden while its person is away and returns when they sit down.

## What changed in `view.ts` after the spec review

- A `CHANGES` verdict goes to the builder even without an earlier approval; a new push after it goes back to Astra.
- Approvals must match the full head SHA and the same PR. Before, a missing or shortened SHA could count as current.
- Missing and skipped checks are named in the action line; there is a new `missing` check status.
- Mergeability must be an explicit yes. A closed, unmerged PR gets its own reason.
- A PR merged on GitHub asks for the lesson even if the board still says review. A board that says merged without a merged PR is flagged.
- Failing acceptance tests in the `tests` and `plan` stages no longer send the task to the builder.
- Active work comes before older merged tasks on a builder's desk.
- `Not verified yet` is shown when no refresh has ever succeeded.

## Mailbox format the reader expects

`BOARD.md` has fenced `json` blocks, each with one task record or an array of them. The spec does not fix the field names, so these are the ones chosen:

```json
{"id":"T-004","title":"Show the last commit","owner":"builder","stage":"review",
 "branch":"task/T-004-last-commit","pr":18,"doneWhen":"…","blocker":null,
 "planRevision":"p1","startedAt":"2026-12-29T09:00:00Z","reviewRequestedAt":"…","lessonRecorded":false}
```

- `id`, `owner` (`builder` or `second-builder`), `stage`, `branch` and `doneWhen` are required. `pr` is a number or null.
- `blocker` is `{"owner":"Yuvaraj","question":"…","since":"<UTC time>"}`.
- Verdicts are `reviews/astra/<task>/<n>.json` as in the spec. Code verdicts need the PR and the full 40-character head SHA.
- Bad or clashing records are flagged under the page title and kept out of the queues. JSON that cannot be parsed in `BOARD.md` fails the refresh.
- `HANDOFF.md` is optional; its first line is shown under the page title.

## Live mode: mailbox and CI

- **Mailbox**: `office/mailbox` is published as a separate branch with `PROTOCOL.md`, `BOARD.md` (T-004 at `todo`), an empty `reviews/astra/` and `HANDOFF.md`.
- **CI**: `.github/workflows/checks.yml` runs on push and pull request. Its two jobs, `Unit tests` (`src/`) and `Acceptance tests` (`tests/acceptance/`), match `expectedChecks` in `office.config.json`.
- **`Acceptance tests` fails on purpose** with "No acceptance tests yet" until Astra adds `tests/acceptance/<task>/*.test.ts`.
- **Known gap**: for a `todo` task the desk says the builder should start, but the spec has Astra write tests first. Moving the board stage to `tests` puts the task on Astra's desk.
- The M1 line "one real PR matches GitHub" stays open until a board task has a PR.

## How to run

```bash
npm install
npm test        # 287 tests, no network
npm run build   # both type checks, then vite build
```

## Verification results

- `npm test` at the end of M1: 40 passed (21 in `view.test.ts`, 19 in `github.test.ts`).
- `npm run build`: succeeded; Vite still warns about Phaser's bundle size.
- Production build driven in Chromium with the test responses: first load, live success, new push, 403 and both fixed bugs.
- The JSON in `src/source/__fixtures__` was written by hand in the shape of GitHub's responses, because the repo had no PRs, checks or mailbox to record at the time.

## What's left

- **M0**: run the T-004 loop for real, starting with Astra's acceptance tests.
- **M2**: judge the room on live data (both next actors named in ten seconds).
- **M3**: stale-age threshold, accessibility audit, cleared art.

---

## Earlier: M0b (fixture room)

Milestone **M0b** of Agent Office from [docs/SPEC-v0.4.md](docs/SPEC-v0.4.md): a read-only 2D pixel office driven entirely by local JSON fixtures (no GitHub calls, no network requests, no tokens).

- **State & types (`src/state/types.ts`)**: `Desk`, `Task`, `OfficeState`, `Verdict`, `CheckRun`, `PullRequestInfo`, `TaskBlocker`, and `RefreshState` matching the spec's `office/mailbox` board and verdict records.
- **4 local JSON fixtures (`src/state/fixtures/`)**:
  1. `01-builder-working.json` — Builder working on `T-004` with a failing `Empty history` check on `c08eb91` (plus `T-003` merged with lesson missing on Second builder).
  2. `02-new-push-after-approval.json` — Builder pushed `c08eb91` after Astra approved `7aa31c2`; old approval remains visible as history, Astra owns the next review, Second builder is not enabled, and the Boss's ready queue stays empty.
  3. `03-blocked-decision.json` — `T-004` blocked on Yuvaraj's decision (`"Compact or detailed empty desk? Waiting 3h."`), while `T-005` passes on an approved head and is ready to inspect.
  4. `04-refresh-failed.json` — Refresh failed while an item was previously ready; every station shows `"Last verified at 10:42 UTC. Current state unknown."` and queues are marked unavailable.
- **Pure view derivation (`src/state/view.ts`)**: `deriveOfficeView(state)` computes distinct per-desk next-action lines, short room bubbles, test lamps only where tests exist, next person, sprite activity, quiet-clock (>24h), approval history, and ordered queues (`readyToInspect`, `decisionsNeeded`, `waitingForAstra`).
- **Vitest suite (`src/state/view.test.ts`)**: 14 tests covering all 4 fixtures, queue honesty rules, distinct actor vs waiting-for lines, and test-lamp rules.
- **2D Phaser 3 pixel office (`src/room/OfficeScene.ts`, `src/room/createOfficeGame.ts`)**: Original procedural pixel art drawn in code for Builder, Second builder, Astra, Meeting table, and Boss's office with 3x larger characters, short status bubbles, animated walking to/from the meeting table, typing bursts, and strict canvas containment.
- **Accessible HTML UI (`index.html`, `src/ui/officePanel.ts`, `src/main.ts`, `src/styles.css`)**:
  - Single derived `OfficeView` drives both the Phaser room and the plain HTML text view (summary queues + semantic table).
  - Fixture selector dropdown to switch between the 4 sample states.
  - Keyboard-accessible station buttons (Tab / Arrow keys) synced with the Phaser room and side inspector panel.
  - Reduced-motion support via `prefers-reduced-motion: reduce` plus a visible **Pause / Play room motion** toggle button.

### M0b polish pass

1. **Distinct next-action lines per desk**: Only the actor who must act gets the action line (for example, Astra's desk and the meeting table say `"Astra reviewed 7aa31c2. Review c08eb91."` while the builder's desk says `"Waiting for Astra's review of c08eb91."`; Yuvaraj's queues get decision/inspect/lesson actions while the builder desks show `"Waiting for Yuvaraj..."`). Added dedicated unit tests in `src/state/view.test.ts`.
2. **Lamps only where tests exist**: Boss's office shows no test lamp (even in stale state). Idle enabled desks show `"Available"` and disabled desks show `"Not enabled"` instead of a grey `Unknown` lamp. Grey `Unknown` is reserved for tasks with missing/skipped check results or unverified refresh failures.
3. **Contained Phaser canvas**: Disabled Phaser `expandParent` and `CENTER_BOTH`, locked `.canvas-frame` / `.phaser-root` with `position: relative/absolute`, `overflow: hidden`, and `contain: layout paint style`, and added a `ResizeObserver` refresh so nothing from Phaser ever draws outside the room canvas into the HTML text view.
4. **Office-first room layout & animation**: Redesigned `OfficeScene.ts` with wood floor planks, sunlit windows, woven meeting rug, glass-partitioned Boss's office, 3x larger pixel characters, and minimal in-room text (only station nameplates and short status bubbles; full details live in the side panel). Characters walk smoothly to the meeting table when they own a review and back to their desk otherwise, and builders animate typing when actively coding or when a new commit appears—respecting both `prefers-reduced-motion` and the Pause/Play toggle.
