# T-018 · Dot code review 2

**APPROVED** for the offline simulated replay on [PR #8](https://github.com/yuva-py/Agent-office/pull/8), exact head `7cc1cdaab902d0c2456f4619e773aaad1048d034`, base `17b4ce34e0512f691de2fb2a94ec56786ddc5fb8`, plan p1. This closes the Live cancellation finding on 2dd47c0. Any new push requires a fresh review. Yuvaraj alone publishes mailbox records and merges.

## Independent verification

Compared both revisions. The plan, acceptance suite and prior plan verdict are unchanged. Opening replay now calls live.cancel() before switching modes. Repository changes also cancel. Each refresh has its own abort signal and late completions cannot clear the new refresh. The browser regression starts counting before the click and holds a request rather than waiting five seconds to start measuring.

I ran Node 24 probes on both heads' Live and GitHub source modules with local TypeScript import suffixes and synthetic transport. Holding the first mailbox ref and releasing it after the transition produced a further tree read on the old revision for both replay and repository switch. The corrected revision aborted the signal and dispatched no subsequent read. A quick return started a fresh ref request, ignored the prior result and cleared the busy state when the replacement completed. Cancelling during delayed body reading also stopped the corrected chain.

[PR workflow](https://github.com/yuva-py/Agent-office/actions/runs/53286769321) and [push workflow](https://github.com/yuva-py/Agent-office/actions/runs/53286764952) succeeded. The builder reports 644 tests and eight browser checks. I did not rerun the full suite or browser checks, WSL, live GitHub refresh or real models. Existing session validation on tab return is intentionally separate from repository reads. This approval covers the recorded simulation only.

Proposed lesson: measure requests from the instant a mode changes. Cancel the old operation at dispatch and guard late results independently. Keep the historical mailbox draft separate from current publication.
