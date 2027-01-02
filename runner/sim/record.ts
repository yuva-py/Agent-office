import { isObject } from '../core/read';
import type { RunEvent } from '../core/types';
import type { Recording } from '../../src/replay/recording';
import type { DemoRun } from './demo';

type Fields = Record<string, unknown>;

/** Copies named fields only, so a new field in the log stays out until it is added here. */
function pick(from: unknown, ...names: string[]): Fields {
  const source = isObject(from) ? from : {};
  return Object.fromEntries(names.filter((name) => name in source).map((name) => [name, source[name]]));
}

const BINDING = ['repo', 'pr', 'planRevision', 'baseSha', 'headSha'];
const JOB = [
  'task', 'repo', 'pr', 'planRevision', 'planBlob', 'baseSha', 'startSha', 'branch', 'branchExists',
  'doneWhen', 'builder', 'reviewer', 'maxFixes', 'simulated',
];
const OBSERVATION = [
  ...BINDING, 'planBlob', 'verified', 'open', 'merged', 'mergeable', 'checks', 'cancelled',
  'simulated', 'doneWhen', 'branch', 'owner', 'stage', 'blocker',
];

function resultOf(kind: string, result: unknown): Fields {
  const source: Fields = isObject(result) ? result : {};
  switch (kind) {
    case 'observe':
      return pick(source, ...OBSERVATION);
    case 'build':
      return {
        ...pick(source, 'status', 'summary', 'changed'),
        candidate: pick(source.candidate, 'headSha', 'baseSha'),
      };
    case 'check': {
      const ran = Array.isArray(source.ran) ? source.ran : [];
      return {
        ...pick(source, 'state', 'findings', 'isolated'),
        ran: ran.map((check) => pick(check, 'name', 'passed')),
      };
    }
    default:
      return pick(source, ...BINDING, 'verdict', 'findings', 'notes');
  }
}

function stepOf(step: unknown): Fields {
  const copy = pick(step, 'kind', 'op', 'round', 'parentSha', 'feedback', 'headSha', 'earlierFindings');
  return isObject(step) && step.binding ? { ...copy, binding: pick(step.binding, ...BINDING) } : copy;
}

/** Without times: the demo's clock is invented, and nothing depends on it. */
function eventOf(event: RunEvent, kind: string): Fields {
  const { seq, type } = event;
  switch (event.type) {
    case 'run-started': {
      const details: Fields = isObject(event.details) ? event.details : {};
      return {
        seq, type, run: event.run, job: pick(event.job, ...JOB),
        details: {
          ...pick(details, 'title'),
          builder: pick(details.builder, 'name'),
          reviewer: pick(details.reviewer, 'name'),
        },
      };
    }
    case 'step-started':
      return { seq, type, step: stepOf(event.step) };
    case 'step-finished':
      return { seq, type, op: event.op, result: resultOf(kind, event.result) };
    case 'resumed':
      return { seq, type, command: event.command };
    case 'outcome':
      return {
        seq, type, outcome: pick(event.outcome, 'status', 'reason', 'reviewedSha', 'approvedSha'),
      };
    default:
      throw new Error(`The demo should not have logged "${type}".`);
  }
}

/** The demo as a file for the office: what happened, and the code it was about. */
export async function recordingOf({ events, git }: DemoRun): Promise<string> {
  let kind = '';
  const code: Recording['code'] = [];
  const copies: Fields[] = [];
  for (const event of events) {
    if (event.type === 'step-started') kind = event.step.kind;
    const copy = eventOf(event, kind);
    copies.push(copy);
    if (event.type !== 'step-finished' || kind !== 'build') continue;
    // The log names the commit and its files. Their text comes from Git, by full SHA
    const { candidate, changed } = copy.result as { candidate: { headSha: string }; changed: string[] };
    const files: { path: string; text: string }[] = [];
    for (const path of changed) {
      const blob = await git.blobAt(candidate.headSha, path);
      if (!blob) throw new Error(`${path} is not in ${candidate.headSha}.`);
      files.push({ path, text: await git.readBlob(blob) });
    }
    code.push({ sha: candidate.headSha, files });
  }
  return `${JSON.stringify({ format: 1, simulated: true, events: copies, code }, null, 2)}\n`;
}
