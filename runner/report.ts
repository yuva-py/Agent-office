import { replay } from './core/decide';
import { isObject } from './core/read';
import type { Outcome, RunEvent } from './core/types';

const HEADLINE: Record<Outcome['status'], string> = {
  'reviewed-locally': 'REVIEWED LOCALLY, not published',
  ready: 'READY for your decision',
  paused: 'PAUSED',
  blocked: 'BLOCKED',
  merged: 'MERGED already',
  cancelled: 'CANCELLED',
};

interface RunDetails {
  builder?: { name: string; agent: string };
  reviewer?: { name: string; agent: string };
  isolated?: boolean;
}

const time = (at: string) => `${at.slice(0, 19).replace('T', ' ')} UTC`;
const firstLines = (text: string) => text.split('\n').slice(0, 6).join('\n      ');

/** What happened, step by step, from the log alone. */
export function trace(events: readonly RunEvent[]): string[] {
  const first = events[0];
  if (first?.type !== 'run-started') return ['The log is empty.'];
  const details = (first.details ?? {}) as RunDetails;
  const who = { build: details.builder, review: details.reviewer };
  const lines = [
    `${first.run}: ${first.job.task} in ${first.job.repo}, plan ${first.job.planRevision}`,
    `  target ${first.job.baseSha}`,
    `  start  ${first.job.startSha}`,
  ];
  let kind = '';
  for (const event of events.slice(1)) {
    const at = event.at.slice(11, 19);
    switch (event.type) {
      case 'step-started':
        kind = event.step.kind;
        if (event.step.kind === 'build' || event.step.kind === 'review') {
          const actor = who[event.step.kind];
          const task =
            event.step.kind === 'review'
              ? `reviews ${event.step.binding.headSha}`
              : event.step.feedback.length > 0
                ? `fixes ${event.step.feedback.length} finding(s)`
                : 'builds';
          lines.push(`${at} ${event.step.op}: ${actor ? `${actor.name} (${actor.agent})` : event.step.kind} ${task}`);
        }
        break;
      case 'step-finished':
        lines.push(...resultLines(kind, event.op, event.result).map((line) => `${at} ${line}`));
        break;
      case 'step-failed':
        lines.push(`${at} ${event.op}: ${event.interrupted ? 'interrupted' : 'failed'}, ${event.reason}`);
        break;
      case 'step-not-launched':
        lines.push(`${at} ${event.op}: never began, so everything is looked at again`);
        break;
      case 'step-abandoned':
        lines.push(`${at} ${event.op}: given up, you chose to repeat it`);
        break;
      case 'resumed':
        lines.push(`${at} picked up again with "${event.command}"`);
        break;
      case 'outcome':
        lines.push(`${at} => ${event.outcome.status}: ${event.outcome.reason}`);
        break;
      case 'run-started':
    }
  }
  return lines;
}

function resultLines(kind: string, op: string, result: unknown): string[] {
  if (!isObject(result)) return [`${op}: no usable result`];
  const findings = Array.isArray(result.findings) ? result.findings : [];
  const listed = findings.map((finding) => `    - ${firstLines(String(finding))}`);
  const session = result.sessionId ? ` [session ${String(result.sessionId)}]` : '';
  switch (kind) {
    case 'observe': {
      const notes = Array.isArray(result.notes) ? result.notes.map((note) => `    note: ${String(note)}`) : [];
      return [
        result.verified
          ? `${op}: GitHub shows ${result.pr === null ? 'no PR' : `PR #${String(result.pr)} at ${String(result.headSha)}, checks ${String(result.checks)}`}, target ${String(result.baseSha)}`
          : `${op}: not verified, ${String(result.reason)}`,
        ...notes,
      ];
    }
    case 'build': {
      const candidate = isObject(result.candidate) ? result.candidate.headSha : 'nothing';
      const changed = Array.isArray(result.changed) ? result.changed.join(', ') : '';
      return [`${op}: produced ${String(candidate)}${changed && ` (${changed})`}${session}`];
    }
    case 'check': {
      const ran = Array.isArray(result.ran) ? result.ran : [];
      const each = ran.map((check) => (isObject(check) ? `${String(check.name)} ${check.passed ? 'passed' : 'FAILED'}` : ''));
      return [
        `${op}: ${each.join(', ') || String(result.state)}${result.isolated === false ? ' (not sandboxed)' : ''}`,
        ...listed,
      ];
    }
    default:
      return [`${op}: ${String(result.verdict)} on ${String(result.headSha)}${session}`, ...listed];
  }
}

/** The answer for someone who only wants to know what to do next. */
export function summary(events: readonly RunEvent[]): string[] {
  const first = events[0];
  const state = replay(events);
  const last = state.outcome;
  if (first?.type !== 'run-started' || !last) return ['The run has no result yet. Use "resume" to continue it.'];
  const { outcome, at } = last;
  const { run, job } = first;
  const details = (first.details ?? {}) as RunDetails;
  const lines = [HEADLINE[outcome.status], `${outcome.reason}.`, `As of ${time(at)}.`];
  if (outcome.reviewedSha) lines.push(`Reviewed commit: ${outcome.reviewedSha}`);
  if (outcome.status === 'ready') {
    lines.push(
      'This describes the moment above, so run "verify" again right before you merge.',
      'The protocol still needs the published review verdict for this PR. You decide on the merge.',
    );
  }
  const agentStep = state.failed && ['build', 'review'].includes(state.failed.step.kind);
  if (outcome.status === 'paused' || agentStep) {
    lines.push(
      agentStep
        ? `To start that agent again, which costs another session: resume ${run} --repeat-step`
        : outcome.reviewedSha
          ? `Later: verify ${run}`
          : `Later: resume ${run}`,
    );
  }
  if (details.isolated === false) {
    lines.push('ISOLATION NOT PROVEN: the checks ran without a sandbox, because you allowed it.');
  }
  if (job.simulated) return lines.map((line) => `SIMULATED  ${line}`);
  return lines;
}

/** How Yuvaraj moves the reviewed commit to GitHub, unchanged. */
export function publishSteps(
  repository: string,
  events: readonly RunEvent[],
): string[] {
  const first = events[0];
  const { outcome } = replay(events);
  const sha = outcome?.outcome.reviewedSha;
  const isLocal = outcome?.outcome.status === 'reviewed-locally';
  if (first?.type !== 'run-started' || !first.job.branch || !sha || !isLocal) return [];
  const build = events.findLast(
    (event) =>
      event.type === 'step-finished' &&
      isObject(event.result) &&
      isObject(event.result.candidate) &&
      event.result.candidate.headSha === sha,
  );
  if (build?.type !== 'step-finished') return [];
  return [
    'To publish exactly this commit, run in your own clone:',
    `  git fetch ${repository} refs/runs/${first.run}/${build.op}`,
    `  git push origin ${sha}:refs/heads/${first.job.branch}`,
    `If the board or the branch may have changed by then, run "verify ${first.run}" first.`,
    'Do not squash or amend it, or it needs a new review. Then name the PR on the board and run:',
    `  verify ${first.run}`,
  ];
}
