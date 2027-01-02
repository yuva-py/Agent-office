import type { CheckState, Observation } from '../core/types';
import type { PrivateRepository } from '../git/repository';
import { createGitHubSource } from '../../src/source/github';
import type { Task, TeamMember } from '../../src/state/types';
import { findApprovedPlan } from './plan';

/** One consistent look at the board, the plan, the PR and the target branch. */
export interface Sighting extends Observation {
  title: string;
  doneWhen: string;
  branch: string;
  owner: string;
  stage: string;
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

/** All runs of a required check must pass. Others are only worth a note. */
function requiredState(task: Task, required: readonly string[]): CheckState {
  const states = required.map((name) => {
    const runs = task.checks.filter((check) => check.name === name);
    for (const state of ['fail', 'pending'] as const) {
      if (runs.some(({ status }) => status === state)) return state;
    }
    // A skipped check proves nothing
    return runs.length > 0 && runs.every(({ status }) => status === 'pass') ? 'pass' : 'missing';
  });
  return (['fail', 'missing', 'pending'] as const).find((state) => states.includes(state)) ?? 'pass';
}

/** A published CHANGES on this very head outweighs any review made here. */
function objectionTo(task: Task): string | undefined {
  const latest = task.verdicts.filter(({ kind }) => kind === 'code').at(-1);
  return latest?.verdict === 'CHANGES' && latest.headSha === task.pr?.headSha
    ? `The published verdict ${latest.sequence} asks for changes on this commit`
    : undefined;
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
    const before = await git.remoteTips([mailboxBranch, baseBranch]);
    const mailboxSha = before.get(mailboxBranch);
    const baseSha = before.get(baseBranch);
    if (!mailboxSha || !baseSha) {
      return { reason: `${mailboxSha ? baseBranch : mailboxBranch} was not found` };
    }
    const office = await source.refresh();
    if (office.refresh.status !== 'ok') {
      return { reason: office.refresh.error ?? 'the office could not be read' };
    }
    const task = office.tasks.find(({ id }) => id === config.task);
    if (!task) return { issue: `${config.task} is not on the board` };
    if (task.recordIssue) return { issue: `The board record is not usable: ${task.recordIssue}` };

    const headSha = task.latestCommit?.sha ?? null;
    const closed = task.pr?.state === 'closed';
    await git.fetch([mailboxBranch, baseBranch], task.pr?.number ?? null);
    if (!task.pr && headSha) await git.fetch([task.branch]);
    const plan = await findApprovedPlan(git, mailboxSha, task);

    const after = await git.remoteTips([mailboxBranch, baseBranch]);
    if (after.get(mailboxBranch) !== mailboxSha || after.get(baseBranch) !== baseSha) {
      return 'moved';
    }
    // Two sources for one fact: they must agree
    if (headSha && !(await git.has(headSha))) return 'moved';

    const objection = objectionTo(task);
    const notes = task.checks
      .filter(({ name, status }) => status !== 'pass' && !config.requiredChecks.includes(name))
      .map(({ name, status }) => `${name}: ${status} (not required)`);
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
