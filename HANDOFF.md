# HANDOFF — Agent Office M0b (Fixture Room)

## What was built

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

## What changed in the M0b polish pass

1. **Distinct next-action lines per desk**: Only the actor who must act gets the action line (for example, Astra's desk and the meeting table say `"Astra reviewed 7aa31c2. Review c08eb91."` while the builder's desk says `"Waiting for Astra's review of c08eb91."`; Yuvaraj's queues get decision/inspect/lesson actions while the builder desks show `"Waiting for Yuvaraj..."`). Added dedicated unit tests in `src/state/view.test.ts`.
2. **Lamps only where tests exist**: Boss's office shows no test lamp (even in stale state). Idle enabled desks show `"Available"` and disabled desks show `"Not enabled"` instead of a grey `Unknown` lamp. Grey `Unknown` is reserved for tasks with missing/skipped check results or unverified refresh failures.
3. **Contained Phaser canvas**: Disabled Phaser `expandParent` and `CENTER_BOTH`, locked `.canvas-frame` / `.phaser-root` with `position: relative/absolute`, `overflow: hidden`, and `contain: layout paint style`, and added a `ResizeObserver` refresh so nothing from Phaser ever draws outside the room canvas into the HTML text view.
4. **Office-first room layout & animation**: Redesigned `OfficeScene.ts` with wood floor planks, sunlit windows, woven meeting rug, glass-partitioned Boss's office, 3x larger pixel characters, and minimal in-room text (only station nameplates and short status bubbles; full details live in the side panel). Characters walk smoothly to the meeting table when they own a review and back to their desk otherwise, and builders animate typing when actively coding or when a new commit appears—respecting both `prefers-reduced-motion` and the Pause/Play toggle.

## How to run

```bash
npm install
npm test        # runs Vitest (14 tests)
npm run build   # runs tsc --noEmit && vite build
npm run dev     # starts local Vite dev server
```

## Verification results

- `npm test`: **14 passed (14)** in `src/state/view.test.ts`
- `npm run build`: **`tsc --noEmit && vite build`** succeeded with 0 errors

## What's left (next milestones)

- **M0 (Prove the loop)**: Complete the pilot workflow loop for `T-004` ("Show the last commit") with Astra's failing acceptance test commit, 5-line plan, review on exact head, Yuvaraj merge, and recorded lesson.
- **M1 (Read one project)**: Add the `office/mailbox` reader and read-only GitHub REST API adapter (branches, PRs, check runs) with offline acceptance tests.
- **M2 (Useful room)**: Wire live GitHub snapshots and manual refresh button into the M0b room and text view.
- **M3 (Release v0.1)**: Add rate-limit backoff, stale-age thresholds, full accessibility audit, and cleared/finalized pixel art or Tiled map if desired.
