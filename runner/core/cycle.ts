import { approvedCandidate, decide, isAgentStep, replay } from './decide';
import type { RunState } from './decide';
import type { EventBody, Outcome, RunEvent, WorkStep } from './types';

export interface Journal {
  readonly events: readonly RunEvent[];
  /** Returns only once the event is stored for good. */
  append(body: EventBody): void;
}

/** What is left of a step that the log does not finish. */
export type Recovered =
  | { kind: 'result'; result: unknown }
  /** Proven: nothing was launched. */
  | { kind: 'not-started' }
  /** The agent outlived the runner. Its step stays open until it ends. */
  | { kind: 'running'; reason: string }
  | { kind: 'unknown'; reason: string };

type StepOf<K extends WorkStep['kind']> = Extract<WorkStep, { kind: K }>;

/** The work outside the decisions. Results are checked when the log is read. */
export interface Ports {
  observe(step: StepOf<'observe'>): Promise<unknown>;
  build(step: StepOf<'build'>): Promise<unknown>;
  check(step: StepOf<'check'>): Promise<unknown>;
  review(step: StepOf<'review'>): Promise<unknown>;
  recover?(step: StepOf<'build' | 'review'>): Promise<Recovered>;
}

/** The step was stopped from outside, so how far it got is unknown. */
export class InterruptedError extends Error {}

const message = (error: unknown) =>
  error instanceof Error && error.message ? error.message : 'unknown error';

/** Runs a journal forward until the decisions say stop. */
export async function advance(
  journal: Journal,
  ports: Ports,
  options: { agents?: boolean; signal?: AbortSignal } = {},
): Promise<Outcome> {
  const { agents = true, signal } = options;
  const end = (outcome: Outcome) => {
    journal.append({ type: 'outcome', outcome });
    return outcome;
  };

  async function perform(step: WorkStep): Promise<void> {
    let result: unknown;
    try {
      result = await execute(step, ports);
    } catch (error) {
      const interrupted = error instanceof InterruptedError;
      journal.append({
        type: 'step-failed',
        op: step.op,
        reason: message(error),
        ...(interrupted && { interrupted }),
      });
      return;
    }
    // Outside the try: a log that cannot be written must stop the run
    journal.append({ type: 'step-finished', op: step.op, result: result ?? null });
  }

  for (;;) {
    const state = replay(journal.events);
    const next = decide(state);
    if (next.kind === 'stop') return end(next.outcome);
    const step = next.kind === 'recover' ? next.step : next;
    const pause = (reason: string) => end(paused(state, reason));
    if (signal?.aborted) return pause('You stopped the run');
    if (isAgentStep(step) && !agents) {
      return pause(`The run would need ${step.kind === 'build' ? 'another build' : 'a review'} first`);
    }
    if (next.kind === 'recover') {
      const waiting = await settle(next.step, journal, ports, perform);
      if (waiting) return pause(waiting);
    } else {
      journal.append({ type: 'step-started', step });
      await perform(step);
    }
  }
}

function paused(state: RunState, reason: string): Outcome {
  const reviewedSha = approvedCandidate(state);
  return { status: 'paused', reason, ...(reviewedSha && { reviewedSha }) };
}

function execute(step: WorkStep, ports: Ports): Promise<unknown> {
  switch (step.kind) {
    case 'observe':
      return ports.observe(step);
    case 'build':
      return ports.build(step);
    case 'check':
      return ports.check(step);
    case 'review':
      return ports.review(step);
  }
}

/**
 * Ends a step that was cut off, without ever launching an agent twice.
 * Returns why it cannot end yet, if so.
 */
async function settle(
  step: WorkStep,
  journal: Journal,
  ports: Ports,
  perform: (step: WorkStep) => Promise<void>,
): Promise<string | null> {
  if (step.kind === 'observe' || step.kind === 'check') {
    await perform(step);
    return null;
  }
  let found: Recovered;
  try {
    found = (await ports.recover?.(step)) ?? {
      kind: 'unknown',
      reason: 'nothing was kept',
    };
  } catch (error) {
    found = { kind: 'unknown', reason: message(error) };
  }
  if (found.kind === 'running') return found.reason;
  if (found.kind === 'not-started') {
    // The task may have been cancelled or changed since, so decide again
    journal.append({ type: 'step-not-launched', op: step.op });
    return null;
  }
  journal.append(
    found.kind === 'result'
      ? { type: 'step-finished', op: step.op, result: found.result ?? null }
      : { type: 'step-failed', op: step.op, reason: found.reason, interrupted: true },
  );
  return null;
}
