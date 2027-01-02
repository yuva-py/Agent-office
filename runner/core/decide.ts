import { isFullSha, readCandidate, readChecks, readObservation, readReview } from './read';
import type {
  Binding,
  Job,
  Observation,
  Outcome,
  OutcomeStatus,
  Round,
  RunEvent,
  Step,
  WorkStep,
} from './types';

export interface RunState {
  job: Job;
  rounds: Round[];
  /** Null once an agent has worked since, or the run was picked up again. */
  observation: Observation | null;
  /** Whether the task's branch was ever there, so that it can vanish. */
  branchSeen: boolean;
  /** Started, with no end in the log. */
  open: WorkStep | null;
  failed: { step: WorkStep; reason: string; interrupted: boolean } | null;
  /** How often each kind of step was started. */
  started: Record<WorkStep['kind'], number>;
  /** The latest outcome in the log. A record of the past, never a current fact. */
  outcome: { outcome: Outcome; at: string } | null;
}

const short = (sha: string) => sha.slice(0, 7);

export function isAgentStep(step: WorkStep): boolean {
  return step.kind === 'build' || step.kind === 'review';
}

function seenShas({ job, rounds }: RunState): string[] {
  return [job.startSha, ...rounds.flatMap(({ headSha }) => headSha ?? [])];
}

/** Rebuilds the state of a run from its log. */
export function replay(events: readonly RunEvent[]): RunState {
  const [first, ...rest] = events;
  if (first?.type !== 'run-started') throw new Error('The log has no start.');
  const { job } = first;
  const state: RunState = {
    job,
    rounds: job.reviewFirst
      ? [{ parentSha: job.startSha, feedback: [], headSha: job.startSha }]
      : [],
    observation: null,
    branchSeen: job.branchExists === true,
    open: null,
    failed: null,
    started: { observe: 0, build: 0, check: 0, review: 0 },
    outcome: null,
  };
  for (const event of rest) apply(state, event);
  return state;
}

function apply(state: RunState, event: RunEvent): void {
  switch (event.type) {
    case 'run-started':
      throw new Error('The log starts twice.');
    case 'step-started':
      if (state.open) throw new Error('The log starts a step inside another.');
      state.open = event.step;
      state.failed = null;
      state.started[event.step.kind]++;
      return;
    case 'step-finished':
      finish(state, closeStep(state, event.op), event.result);
      return;
    case 'step-failed':
      state.failed = {
        step: closeStep(state, event.op),
        reason: event.reason,
        interrupted: event.interrupted === true,
      };
      return;
    case 'step-not-launched':
      closeStep(state, event.op);
      // Time has passed, so the step needs fresh facts like any other
      state.observation = null;
      return;
    case 'step-abandoned':
      if (state.failed?.step.op !== event.op) {
        throw new Error('The log repeats a step that did not fail.');
      }
      state.failed = null;
      return;
    case 'resumed':
      state.observation = null;
      // Looking again is free. Starting an agent again is not.
      if (state.failed && !isAgentStep(state.failed.step)) state.failed = null;
      return;
    case 'outcome':
      state.outcome = { outcome: event.outcome, at: event.at };
  }
}

function closeStep(state: RunState, op: string): WorkStep {
  const step = state.open;
  if (step?.op !== op) throw new Error('The log ends a step that is not open.');
  state.open = null;
  return step;
}

function finish(state: RunState, step: WorkStep, result: unknown): void {
  if (step.kind === 'observe') {
    state.observation = readObservation(result);
    if (!state.observation) {
      state.failed = {
        step,
        reason: 'GitHub’s answer was incomplete',
        interrupted: false,
      };
    }
    if (state.observation?.verified && state.observation.headSha) state.branchSeen = true;
    return;
  }
  if (step.kind === 'build') {
    state.observation = null;
    const { parentSha, feedback } = step;
    const candidate = readCandidate(result, state.job.baseSha, seenShas(state));
    state.rounds.push({ parentSha, feedback, ...candidate });
    return;
  }
  const round = state.rounds.at(-1);
  if (!round) throw new Error('The log checks a candidate that was never built.');
  if (step.kind === 'check') {
    round.checks = readChecks(result);
    return;
  }
  state.observation = null;
  Object.assign(round, readReview(result, step.binding));
}

/** The reviewed candidate, if the latest review approved it. */
export function approvedCandidate({ rounds }: RunState): string | undefined {
  const last = rounds.at(-1);
  return last?.review?.verdict === 'APPROVED' ? last.headSha : undefined;
}

function jobIssue(job: Job): string | null {
  if (job.builder === job.reviewer) return 'The builder cannot review its own work';
  if (!Number.isSafeInteger(job.maxFixes) || job.maxFixes < 0) {
    return 'The fix limit must be a whole number, zero or more';
  }
  if (!isFullSha(job.baseSha) || !isFullSha(job.startSha)) {
    return 'The run does not name its starting commits in full';
  }
  return null;
}

/** The single place that decides what a run does next. It reads nothing else. */
export function decide(state: RunState): Step {
  const { job, rounds } = state;
  const reviewedSha = approvedCandidate(state);
  const stop = (status: OutcomeStatus, reason: string): Step => ({
    kind: 'stop',
    outcome: { status, reason, ...(reviewedSha && { reviewedSha }) },
  });
  const next = (kind: WorkStep['kind']) => `${kind}-${state.started[kind] + 1}`;

  const badJob = jobIssue(job);
  if (badJob) return stop('blocked', badJob);
  if (state.open) return { kind: 'recover', step: state.open };
  if (state.failed) return stopAfterFailure(state.failed, stop);

  const last = rounds.at(-1);
  if (last?.issue) return stop('blocked', last.issue);
  if (last?.headSha && !last.checks) {
    const { headSha } = last;
    return { kind: 'check', op: next('check'), round: rounds.length, headSha };
  }
  if (last?.checks?.state === 'pending' || last?.checks?.state === 'missing') {
    return stop('blocked', `The local checks are ${last.checks.state}`);
  }

  // From here on, something is launched or declared, so the facts must be fresh
  const feedback =
    last?.checks?.state === 'fail'
      ? last.checks.findings
      : last?.review?.verdict === 'CHANGES'
        ? last.review.findings
        : null;
  if (feedback && rounds.length > job.maxFixes) {
    return stop(
      'blocked',
      `Still open after ${job.maxFixes} ${job.maxFixes === 1 ? 'fix' : 'fixes'}: ${feedback.join(' | ')}`,
    );
  }
  const { observation } = state;
  if (!observation) return { kind: 'observe', op: next('observe') };
  const obstacle = obstacleIn(observation, state);
  if (obstacle) return stop(...obstacle);

  if (!last || feedback) {
    return {
      kind: 'build',
      op: next('build'),
      round: rounds.length + 1,
      parentSha: last?.headSha ?? job.startSha,
      feedback: feedback ?? [],
    };
  }
  const headSha = last.headSha!;
  if (!last.review) {
    const { repo, pr, planRevision, baseSha } = job;
    const binding: Binding = { repo, pr, planRevision, baseSha, headSha };
    return {
      kind: 'review',
      op: next('review'),
      round: rounds.length,
      binding,
      earlierFindings: rounds.at(-2)?.review?.findings ?? [],
    };
  }
  return judge(observation, headSha, stop);
}

type Stop = (status: OutcomeStatus, reason: string) => Step;

function stopAfterFailure(
  { step, reason, interrupted }: NonNullable<RunState['failed']>,
  stop: Stop,
): Step {
  if (step.kind === 'observe') {
    return stop('paused', `GitHub could not be verified: ${reason}`);
  }
  return interrupted
    ? stop('paused', `${step.op} was interrupted: ${reason}`)
    : stop('blocked', `${step.op} failed: ${reason}`);
}

// A task in any other stage is not planned, already finished, or waits for a decision
const WORKING_STAGES = ['plan', 'building', 'changes', 'review'];

/** Why the board does not let this builder work on the task right now, or null. */
export function assignmentIssue(
  { owner, stage, blocker }: Pick<Observation, 'owner' | 'stage' | 'blocker'>,
  { task, builder }: Pick<Job, 'task' | 'builder'>,
): [OutcomeStatus, string] | null {
  if (stage === 'blocked' || typeof blocker === 'string') {
    return ['paused', `The board has ${task} on hold${blocker ? `: ${blocker}` : ''}`];
  }
  if (owner !== undefined && owner !== builder) {
    return ['blocked', `The board gives ${task} to "${owner}", not "${builder}"`];
  }
  if (stage !== undefined && !WORKING_STAGES.includes(stage)) {
    return ['blocked', `${task} is in the stage "${stage}" on the board`];
  }
  return null;
}

/** Why nothing may be launched or declared on these facts, or null. */
function obstacleIn(
  seen: Observation,
  state: RunState,
): [OutcomeStatus, string] | null {
  const { job } = state;
  if (!seen.verified) {
    return ['paused', `GitHub could not be verified: ${seen.reason ?? 'no answer'}`];
  }
  if (seen.repo !== job.repo) return ['blocked', 'The facts belong to another repository'];
  if (Boolean(seen.simulated) !== Boolean(job.simulated)) {
    return ['blocked', 'Simulated work and a real repository cannot be mixed'];
  }
  // A PR that the board links later is fine. Another PR is not.
  if (job.pr !== null && seen.pr !== job.pr) {
    return ['blocked', `The board no longer names PR #${job.pr}`];
  }
  if (seen.merged) return ['merged', 'The PR is already merged'];
  if (seen.cancelled) return ['cancelled', 'The task was cancelled on the board'];
  if (seen.issue) return ['blocked', seen.issue];
  const unassigned = assignmentIssue(seen, job);
  if (unassigned) return unassigned;
  if (seen.branch !== job.branch) {
    return [
      'blocked',
      `The board moved ${job.task} from the branch ${job.branch} to ${seen.branch}. Start a new run`,
    ];
  }
  if (seen.doneWhen !== job.doneWhen) {
    return ['blocked', `The board says something else about when ${job.task} is done. Start a new run`];
  }
  if (seen.planRevision !== job.planRevision || seen.planBlob !== job.planBlob) {
    return ['blocked', 'The approved plan has changed. Start a new run'];
  }
  if (seen.baseSha !== job.baseSha) {
    return [
      'blocked',
      `The target branch moved from ${short(job.baseSha)} to ${short(seen.baseSha)}. Its changes need new checks and a new review`,
    ];
  }
  if (seen.pr !== null && !seen.open) return ['blocked', `PR #${seen.pr} is closed`];
  if (seen.pr === null && seen.headSha === null && state.branchSeen) {
    return ['blocked', `The branch ${job.branch ?? 'of the task'} no longer exists`];
  }
  const expected = seen.headSha === null ? seen.pr === null : seenShas(state).includes(seen.headSha);
  if (!expected) {
    return [
      'blocked',
      seen.headSha
        ? `The branch is at ${seen.headSha}, which this run did not produce. Review that commit`
        : `PR #${seen.pr} has no head commit`,
    ];
  }
  return null;
}

/** What an approved candidate amounts to on GitHub right now. */
function judge(seen: Observation, headSha: string, stop: Stop): Step {
  if (seen.pr === null || seen.headSha !== headSha) {
    return stop(
      'reviewed-locally',
      seen.pr === null
        ? 'Reviewed here. No PR on the board has this commit yet'
        : `Reviewed here. PR #${seen.pr} does not have this commit yet`,
    );
  }
  if (seen.objection) return stop('blocked', seen.objection);
  if (seen.mergeable === false) return stop('blocked', `PR #${seen.pr} has merge conflicts`);
  if (seen.checks === 'fail') return stop('blocked', 'A required check failed on GitHub');
  if (seen.checks !== 'pass') {
    return stop('paused', `The required checks on GitHub are ${seen.checks}`);
  }
  if (seen.mergeable !== true) {
    return stop('paused', 'GitHub has not worked out yet whether the PR can be merged');
  }
  return {
    kind: 'stop',
    outcome: {
      status: 'ready',
      reason: `PR #${seen.pr} is at the reviewed commit and its required checks pass`,
      reviewedSha: headSha,
      approvedSha: headSha,
    },
  };
}
