import type { CheckState, Observation } from '../core/types';
import type { PrivateRepository } from '../git/repository';
import { createGitHubSource } from '../../src/source/github';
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
  requiredChecks: readonly string[];
  git: PrivateRepository;
  fetch: typeof fetch;
  simulated?: boolean;
}

const ATTEMPTS = 2;
// Any app with access can report a check under any name
const CHECK_APP = 'github-actions';

/** All results of a required check must pass. Others are only worth a note. */
function requiredState(task: Task, required: readonly string[]): CheckState {
  const states = required.map((name) => {
    const runs = task.checks.filter((check) => check.name === name && check.app === CHECK_APP);
    for (const state of ['fail', 'pending'] as const) {
      if (runs.some(({ status }) => status === state)) return state;
    }
    // A skipped check proves nothing
    return runs.length > 0 && runs.every(({ status }) => status === 'pass') ? 'pass' : 'missing';
  });
  return (['fail', 'missing', 'pending'] as const).find((state) => states.includes(state)) ?? 'pass';
}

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

function notesOn(checks: readonly CheckRun[], required: readonly string[]): string[] {
  return checks.flatMap(({ name, status, app }) => {
    if (required.includes(name)) {
      // Without an app and a result it is only the reader's own "missing"
      return app === CHECK_APP || (status === 'missing' && !app)
        ? []
        : [`${name}: ${status} from ${app ?? 'an unnamed app'} (not counted)`];
    }
    return status === 'pass' ? [] : [`${name}: ${status} (not required)`];
  });
}

export function createObserver(config: ObserverConfig): { look(): Promise<Look> } {
  const { git, baseBranch, mailboxBranch } = config;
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
    const notes = notesOn(task.checks, config.requiredChecks);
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
        checks: requiredState(task, config.requiredChecks),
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
