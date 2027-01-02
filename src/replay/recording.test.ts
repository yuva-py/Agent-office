import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import demo from './demo.json';
import { KNOWN_DIGEST, readRecording, recordingDigest } from './recording';
import { sha256 } from './sha256';

const copy = () => structuredClone(demo) as Record<string, any>;
const problem = (data: unknown) => {
  const read = readRecording(data);
  return read.ok ? null : read.problem;
};

/** Every place in the recording that holds a single value. */
function* leaves(node: any): Generator<[owner: any, key: string]> {
  for (const key of Object.keys(node)) {
    if (typeof node[key] === 'object' && node[key] !== null) yield* leaves(node[key]);
    else yield [node, key];
  }
}

describe('sha256', () => {
  it('agrees with Node for every padding length and for text beyond ASCII', () => {
    for (let length = 0; length < 200; length++) {
      const text = 'aé→🙂'.repeat(50).slice(0, length * 2);
      expect(sha256(text)).toBe(createHash('sha256').update(text).digest('hex'));
    }
  });
});

describe('readRecording', () => {
  it('accepts the known recording', () => {
    expect(readRecording(copy())).toEqual({ ok: true, recording: demo });
    expect(recordingDigest(demo)).toBe(KNOWN_DIGEST);
  });

  it('refuses a change of any single value', () => {
    const data = copy();
    let tried = 0;
    for (const [owner, key] of leaves(data)) {
      const before = owner[key];
      owner[key] = typeof before === 'string' ? `${before} ` : typeof before === 'number' ? before + 1 : !before;
      expect(problem(data), key).not.toBeNull();
      owner[key] = before;
      tried++;
    }
    expect(tried).toBeGreaterThan(300);
    expect(problem(data)).toBeNull();
  });

  it('refuses the loss of any single event, even when the rest is renumbered', () => {
    for (const i of demo.events.keys()) {
      const data = copy();
      data.events.splice(i, 1);
      expect(problem(data)).not.toBeNull();
      data.events.forEach((event: { seq: number }, at: number) => { event.seq = at + 1; });
      expect(problem(data)).not.toBeNull();
    }
  });

  it('does not take a digest from the file', () => {
    const data = copy();
    data.code[0].files[0].text = 'forged';
    expect(problem({ ...data, digest: recordingDigest(data) })).toContain('fields that do not belong');
    expect(problem(data)).toContain('changed after it was made');
  });

  it('says which event the runner would not have written', () => {
    const data = copy();
    data.events[10].result.verdict = 'APPROVED';
    data.events[10].result.findings = [];
    expect(problem(data)).toBe('Event 14 of the recording does not follow from what happened before it.');
  });

  it('does not fail on values that are no recording at all', () => {
    for (const data of [undefined, 3, 'text', { ...copy(), events: {} }, { ...copy(), events: [null] }]) {
      expect(problem(data)).toMatch(/\S/);
    }
  });
});
