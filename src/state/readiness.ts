import type { Verdict } from './types';

/*
 * What has to hold before anything counts as ready. The office and the runner both
 * use these rules, so that neither calls something ready that the other refuses.
 */

// A task in any other stage is not planned, already finished, or waits for a decision
const WORKING_STAGES: readonly string[] = ['plan', 'building', 'changes', 'review'];

export function isWorkingStage(stage: string): boolean {
  return WORKING_STAGES.includes(stage);
}

/** Any blocker is a hold, whatever the stage says. */
export function isOnHold({ stage, blocker }: { stage?: string; blocker?: unknown }): boolean {
  return stage === 'blocked' || (blocker !== null && blocker !== undefined);
}

/** Compares in full. Short SHAs can be equal for different commits. */
export function shaMatches(
  a: string | null | undefined,
  b: string | null | undefined,
): boolean {
  if (!a || !b) return false;
  return a.toLowerCase() === b.toLowerCase();
}

export function latestPlanVerdict(verdicts: readonly Verdict[]): Verdict | undefined {
  return verdicts
    .filter(({ kind }) => kind === 'plan')
    .sort((a, b) => a.sequence - b.sequence)
    .at(-1);
}

/** The approval of the plan that the board names. Only the newest plan verdict counts. */
export function findPlanApproval({
  planRevision,
  verdicts,
}: {
  planRevision?: string;
  verdicts: readonly Verdict[];
}): { revision: string; verdict: Verdict } | { issue: string } {
  const verdict = latestPlanVerdict(verdicts);
  if (verdict?.verdict !== 'PLAN_OK') {
    return { issue: verdict ? 'The latest plan verdict asks for changes' : 'The plan has no PLAN_OK' };
  }
  const revision = verdict.planRevision;
  if (!revision || revision !== planRevision) {
    return { issue: `The PLAN_OK is for ${revision ?? 'no revision'}, the board names ${planRevision ?? 'none'}` };
  }
  return { revision, verdict };
}
