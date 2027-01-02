# T-018 · Dot code review 1

**CHANGES** for [PR #8](https://github.com/yuva-py/Agent-office/pull/8) at `2dd47c03e070d91649e9b043db558c2a1c56d257`, base `17b4ce34e0512f691de2fb2a94ec56786ddc5fb8`. PLAN_OK p1 stands. One focused correction. Keep the PR open for a fresh exact-head review.

## P1 · Live can start new requests after entering replay

In src/office.ts:258 openReplay changes the displayed mode. The isLive guard stops a completed refresh repainting the page. It does not stop the ongoing request chain. src/source/live.ts:57 awaits the entire refresh. src/source/github.ts:545–549 reads the mailbox ref and subsequently starts the tree fetch. More reads can follow at lines 659–665. The per-request timeout does not cancel a refresh on transition.

I ran the head's Live and GitHub modules in Node 24 with TypeScript transformation and local import suffixes, using synthetic fetch. Held the mailbox ref request, marked the transition as openReplay does without cancelling the source, then released the ref with a valid synthetic SHA. Observed a NEW /git/trees/<sha>?recursive=1 request in replay. This was a source-level reproduction with fake transport. No real repo or browser call. It violates the zero new reads requirement even when the late result stays hidden.

tests/browser/replay.cjs:225–240 waits five seconds after opening replay before taking its request baseline. The leak can finish during that interval.

### Acceptance for correction

- Hold the first response of a cold Live read, enter replay, record request starts immediately, then release it. Allow already dispatched requests to settle or abort. No new authenticated reads, including retries, may start during replay. Exercise both button and selector. Do not use a grace period that drops requests.
- Cancel or invalidate the pending read at the source and prevent follow-up dispatch. Choose the simplest implementation that covers shared reads. Check a quick return to Live and a repository switch. No stuck refreshing flag, lost first load, stale overwrite or unhandled abort. Preserve existing sign-in and ordinary Live behavior.
- Include a deterministic regression in the normal test suite plus the tightened browser check. Report failing then passing evidence and the new head. Do not edit Dot's tests or expand into T-019.

## Evidence and limits

[CI](https://github.com/yuva-py/Agent-office/actions/runs/53284693935) succeeded. Workflow includes fixture regeneration and comparison and exclusion of dist/replay.html. Browser checks are separate. The supplied p1 text and both reviewer files match. Reviewed screenshots and sampled the video including the final frame.

Independently ran node --test on the two code snapshots in demo.json. Original code with old tests passed 2/2. Original code with the new tests failed only the shared-prefix case. Corrected code passed 3/3 with those identical new tests. This is independent evidence for the simulated example only. The runner did not record that cross-version experiment.

I did not rerun the complete suite, browser automation, WSL or real providers. The old mailbox draft is historical. Do not publish it as current. Yuvaraj retains publication and merge authority.
