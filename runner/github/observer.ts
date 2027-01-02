import type { Observation } from '../core/types';
import type { PrivateRepository } from '../git/repository';
import { createGitHubSource } from '../../src/source/github';
import { requiredState, toRules } from '../../src/state/checks';
import type { CheckEntry } from '../../src/state/checks';
import type { CheckRun, Task, TeamMember } from '../../src/state/types';
import { findApprovedPlan } from './plan';

/** One consistent look at the board, the plan, the PR and the target branch. */
export interface Sighting extends Observation {
  title: string;
  doneWhen: string;
  branch: string;
  owner: string;
  stage: string;
  blocker: string | null;
  mailboxSha: string;
}

export type Look = { seen: Sighting } | { reason: string } | { issue: string };

export interface ObserverConfig {
  repo: string;
  task: string;
  baseBranch: string;
  mailboxBranch: string;
  team?: readonly TeamMember[];
  requiredChecks: readonly CheckEntry[];
  git: PrivateRepository;
  fetch: typeof fetch;
  simulated?: boolean;
}

const ATTEMPTS = 2;

/**
 * A published CHANGES on this very PR and head outweighs any review made here.
 * Only a later verdict on the same two can settle it.
 */
function objectionTo({ pr, verdicts }: Task): string | undefined {
  const latest = verdicts
    .filter(
      (verdict) =>
        verdict.kind === 'code' &&
        verdict.pr === pr?.number &&
        verdict.headSha?.toLowerCase() === pr?.headSha,
    )
    .at(-1);
  return latest?.verdict === 'CHANGES'
    ? `The published verdict ${latest.sequence} asks for changes on this commit`
    : undefined;
}

/** Results that do not count are still worth a line in the log. */
function notesOn(checks: readonly CheckRun[]): string[] {
  return checks.flatMap(({ name, status, counts, app, appId, ignored }) => {
    if (counts) return [];
    if (ignored !== 'not required') {
      const reporter = app ? `${app}${appId ? ` (app ${appId})` : ''}` : 'an unnamed app';
      return [`${name}: ${status} from ${reporter} (not counted)`];
    }
    return status === 'pass' ? [] : [`${name}: ${status} (not required)`];
  });
}

export function createObserver(config: ObserverConfig): { look(): Promise<Look> } {
  const { git, baseBranch, mailboxBranch } = config;
  const rules = toRules(config.requiredChecks);
  const [owner = '', repo = ''] = config.repo.split('/');
  const source = createGitHubSource(
    {
      owner,
      repo,
      mailboxBranch,
      expectedChecks: [...config.requiredChecks],
      ...(config.team && { team: config.team }),
    },
    { fetch: config.fetch },
  );

  async function lookOnce(): Promise<Look | 'moved'> {
    // Read first and last, so everything in between belongs together
    const mailboxRef = `refs/heads/${mailboxBranch}`;
    const baseRef = `refs/heads/${baseBranch}`;
    const before = await git.remoteRefs([mailboxRef, baseRef]);
    const mailboxSha = before.get(mailboxRef);
    const baseSha = before.get(baseRef);
    if (!mailboxSha || !baseSha) {
      return { reason: `${mailboxSha ? baseBranch : mailboxBranch} was not found` };
    }
    const office = await source.refresh();
    if (office.refresh.status !== 'ok') {
      return { reason: office.refresh.error ?? 'the office could not be read' };
    }
    // The API can lag behind Git, and an old board may hide a hold
    if (office.mailboxSha !== mailboxSha) return 'moved';
    const task = office.tasks.find(({ id }) => id === config.task);
    if (!task) return { issue: `${config.task} is not on the board` };
    if (task.recordIssue) return { issue: `The board record is not usable: ${task.recordIssue}` };

    const headSha = task.latestCommit?.sha ?? null;
    const closed = task.pr?.state === 'closed';
    await git.fetch([mailboxBranch, baseBranch], task.pr?.number ?? null);
    if (!task.pr && headSha) await git.fetch([task.branch]);
    const plan = await findApprovedPlan(git, mailboxSha, task);

    // Two sources for one fact: they must agree. Having the commit proves nothing
    // here, because the runner made it.
    const headRef = task.pr ? `refs/pull/${task.pr.number}/head` : `refs/heads/${task.branch}`;
    const after = await git.remoteRefs([mailboxRef, baseRef, headRef]);
    if (
      after.get(mailboxRef) !== mailboxSha ||
      after.get(baseRef) !== baseSha ||
      (after.get(headRef) ?? null) !== headSha ||
      (headSha && !(await git.has(headSha)))
    ) {
      return 'moved';
    }

    const objection = objectionTo(task);
    const notes = notesOn(task.checks);
    return {
      seen: {
        repo: config.repo,
        pr: task.pr?.number ?? null,
        planRevision: 'issue' in plan ? (task.planRevision ?? '') : plan.revision,
        ...('issue' in plan ? { issue: plan.issue } : { planBlob: plan.blob }),
        baseSha,
        headSha,
        verified: true,
        open: task.pr !== null && !closed && task.pr.merged !== true,
        merged: task.pr?.merged === true,
        mergeable: task.pr?.mergeable ?? null,
        checks: requiredState(task.checks, rules),
        cancelled: task.stage === 'cancelled',
        ...(objection && { objection }),
        ...(task.stage === 'merged' && !task.pr?.merged && {
          issue: 'The board says merged, but GitHub shows no merged PR',
        }),
        ...(task.pr && task.pr.baseBranch !== baseBranch && {
          issue: `PR #${task.pr.number} targets ${task.pr.baseBranch}, not ${baseBranch}`,
        }),
        ...(task.pr?.draft && { objection: `PR #${task.pr.number} is still a draft` }),
        ...(config.simulated && { simulated: true }),
        ...(notes.length > 0 && { notes }),
        title: task.title,
        doneWhen: task.doneWhen,
        branch: task.branch,
        owner: task.owner,
        stage: task.stage,
        blocker: task.blocker && (task.blocker.question || 'no question is named'),
        mailboxSha,
      },
    };
  }

  return {
    async look() {
      const unknown = (reason: string): Look => ({ reason: reason.replace(/\.$/, '') });
      try {
        for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
          const result = await lookOnce();
          if (result === 'moved') continue;
          return 'reason' in result ? unknown(result.reason) : result;
        }
        return unknown('GitHub kept changing while it was read');
      } catch (error) {
        return unknown(error instanceof Error ? error.message : 'unknown error');
      }
    },
  };
}
