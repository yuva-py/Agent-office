import { decide, replay } from '../../runner/core/decide';
import type { RunEvent } from '../../runner/core/types';
import { sha256 } from './sha256';

/** One simulated run of the runner, made by `npm run runner -- demo --record <file>`. */
export interface Recording {
  format: 1;
  simulated: true;
  /** The run's own log, without times, paths, sessions and settings. */
  events: RunEvent[];
  /** The files that each built commit changed, read from Git by full SHA. */
  code: { sha: string; files: { path: string; text: string }[] }[];
}

export type ReadResult =
  | { ok: true; recording: Recording }
  | { ok: false; problem: string };

/**
 * The one recording that this page tells its story about. CI makes the recording again
 * and compares it with the file and with this value, so neither can change alone.
 */
export const KNOWN_DIGEST = '4311b5b28ba426c44566cbe7ccbaa32f8d661457ea8405c7553d96456d8251f0';

export const recordingDigest = (data: unknown): string => sha256(JSON.stringify(data));

const KEYS = ['code', 'events', 'format', 'simulated'];
const EVENTS: readonly string[] = ['run-started', 'step-started', 'step-finished', 'resumed', 'outcome'];

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** What is wrong with a recording, in words for the person looking at it, or null. */
function problemWith(data: unknown): string | null {
  if (!isObject(data)) return 'The file is not a recording.';
  if (data.simulated !== true) return 'The recording does not say that it is simulated.';
  if (data.format !== 1) return 'The recording has a format that this page does not know.';
  if (Object.keys(data).sort().join() !== KEYS.join()) {
    return 'The recording has fields that do not belong in it.';
  }
  const { events } = data;
  if (!Array.isArray(events) || events.length === 0) return 'The recording is empty.';
  for (const [i, event] of events.entries()) {
    if (!isObject(event) || !EVENTS.includes(String(event.type))) {
      return `Event ${i + 1} of the recording is of an unknown kind.`;
    }
    if (event.seq !== i + 1) return `Event ${i + 1} of the recording is missing.`;
  }
  const last = events.at(-1);
  if (last.type !== 'outcome' || last.outcome?.status !== 'blocked') {
    return 'The recording stops before its end.';
  }
  const wrong = firstUnfounded(events);
  if (wrong) {
    return `Event ${wrong} of the recording does not follow from what happened before it.`;
  }
  if (recordingDigest(data) !== KNOWN_DIGEST) {
    return 'The recording was changed after it was made.';
  }
  return null;
}

/** Asks the runner's own rules what comes next, at every point where it decided. */
function firstUnfounded(events: RunEvent[]): number | null {
  for (const [i, event] of events.entries()) {
    if (event.type !== 'step-started' && event.type !== 'outcome') continue;
    try {
      const next = decide(replay(events.slice(0, i)));
      const expected = next.kind === 'stop' ? next.outcome : next;
      const recorded = event.type === 'outcome' ? event.outcome : event.step;
      if (canonical(expected) !== canonical(recorded)) return event.seq;
    } catch {
      return event.seq;
    }
  }
  return null;
}

/** The same text for the same facts, whatever order their fields are in. */
function canonical(value: unknown): string {
  return JSON.stringify(value, (_, inner: unknown) =>
    isObject(inner)
      ? Object.fromEntries(Object.entries(inner).sort(([a], [b]) => (a < b ? -1 : 1)))
      : inner,
  );
}

/** Accepts only the known recording. Everything else gets a reason instead of a story. */
export function readRecording(data: unknown): ReadResult {
  let problem: string | null;
  try {
    problem = problemWith(data);
  } catch {
    problem = 'The recording cannot be read.';
  }
  // The digest matched, so this is exactly the recording that the types describe
  return problem ? { ok: false, problem } : { ok: true, recording: data as Recording };
}
