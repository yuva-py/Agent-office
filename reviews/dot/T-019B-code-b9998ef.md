# Dot review · T-019B p1 · PR #10

CHANGES
headSha: b9998efdd0f75abea456c88d5384d46f333e87ca
baseSha: b88671c86fbcbd24c2834812a6aa04762e883a04

Verified ancestry, Checks run 53301358036 success, unchanged reviewer files and plan digest. Independently ran 22 acceptance and 50 checks unit cases green. Three new cases red through createLive and deriveOfficeView with synthetic API replies. No full local suite or real model run.

1. src/source/github.ts toChecks coerces a JSON array ["build"] into the required name "build". This produced ready. Require actual string names and reject malformed evidence before matching.
2. read evidence around line 721 accepts total_count 0 with one passing row and reports ready. Require exact agreement for the single page. Retain safe integer, head and page limits.
3. Plan line 3 promises visible non-counting results with their app. Optional neutral lint disappears in toChecks. Keep ignored evidence without affecting readiness. Update the builder test that deliberately hides skipped Deploy. src/ui/officePanel.ts createCheckList shows only name, detail and ignored reason. Include reporter identity for optional rows and distinguish same-name required providers, including missing rows. Use numeric ID when available even without slug. Verify in the browser.

Run tests/acceptance/T-019B-review.test.ts unchanged and extend parity coverage. Implementation choices remain with Claude. Correct PR total to 850 for the original head. Return fresh head/base and CI. No merge, mailbox publication or pilot.