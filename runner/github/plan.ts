import type { PrivateRepository } from '../git/repository';
import type { Verdict } from '../../src/state/types';

export interface ApprovedPlan {
  revision: string;
  /** Git blob of the exact text that was approved. */
  blob: string;
}

/**
 * Finds the plan text that the latest plan verdict approved. The commit that added
 * the verdict also holds the plan, so its blob there is the approved one. This
 * trusts the mailbox's history, which only Yuvaraj publishes.
 */
export async function findApprovedPlan(
  repo: PrivateRepository,
  mailboxSha: string,
  task: { id: string; planRevision?: string; verdicts: readonly Verdict[] },
): Promise<ApprovedPlan | { issue: string }> {
  const latest = task.verdicts.filter(({ kind }) => kind === 'plan').at(-1);
  if (latest?.verdict !== 'PLAN_OK') {
    return { issue: latest ? 'The latest plan verdict asks for changes' : 'The plan has no PLAN_OK' };
  }
  const revision = latest.planRevision;
  if (!revision || revision !== task.planRevision) {
    return { issue: `The PLAN_OK is for ${revision ?? 'no revision'}, the board names ${task.planRevision ?? 'none'}` };
  }
  const verdictPath = `reviews/${latest.reviewer}/${task.id}/${latest.sequence}.json`;
  const planPath = `plans/${task.id}.md`;
  const commits = await repo.commitsTouching(mailboxSha, verdictPath);
  if (commits.length !== 1) {
    return { issue: `${verdictPath} was changed after it was published` };
  }
  const blob = await repo.blobAt(commits[0]!, planPath);
  if (!blob) return { issue: `${planPath} was not there when the plan was approved` };
  if ((await repo.blobAt(mailboxSha, planPath)) !== blob) {
    return { issue: `${planPath} has changed since it was approved` };
  }
  const [heading = ''] = (await repo.readBlob(blob)).split(/\r?\n/);
  if (heading.trim() !== `# ${task.id} plan, revision ${revision}`) {
    return { issue: `${planPath} does not say that it is revision ${revision}` };
  }
  return { revision, blob };
}
