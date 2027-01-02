import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { bubblewrap, bubblewrapVersion } from '../checks/sandbox';
import type { RunEvent } from '../core/types';
import type { PrivateRepository } from '../git/repository';
import { runDemo } from './demo';
import { recordingOf } from './record';

const required = Boolean(process.env.CI || process.env.REQUIRE_SANDBOX);

describe.skipIf(!required && !bubblewrapVersion())('the demo’s recording', () => {
  it('is byte for byte the file that the office plays', async () => {
    let recording = '';
    await runDemo(bubblewrap, () => {}, async (run) => {
      recording = await recordingOf(run);
    });
    expect(recording).toBe(readFileSync('src/replay/demo.json', 'utf8'));
  }, 30_000);
});

describe('recordingOf', () => {
  const git = { blobAt: async () => 'blob', readBlob: async () => 'text' } as unknown as PrivateRepository;
  const at = '2027-01-01T00:00:00Z';

  it('copies only the fields it knows', async () => {
    const secret = { sessionId: 'PRIVATE', settingsFile: '/home/PRIVATE', token: 'PRIVATE', transcript: 'PRIVATE' };
    const sha = 'a'.repeat(40);
    const events = [
      { type: 'run-started', run: 'r', job: { task: 'T', ...secret }, details: { title: 'Title', builder: { name: 'B', agent: 'PRIVATE' }, ...secret } },
      { type: 'step-started', step: { kind: 'observe', op: 'observe-1', ...secret } },
      { type: 'step-finished', op: 'observe-1', result: { repo: 'x', ...secret } },
      { type: 'step-started', step: { kind: 'build', op: 'build-1', ...secret } },
      { type: 'step-finished', op: 'build-1', result: { summary: 's', changed: ['a.js'], candidate: { headSha: sha, ...secret }, ...secret } },
      { type: 'step-started', step: { kind: 'check', op: 'check-1', ...secret } },
      { type: 'step-finished', op: 'check-1', result: { state: 'pass', ran: [{ name: 'Unit', passed: true, output: 'PRIVATE' }], ...secret } },
      { type: 'step-started', step: { kind: 'review', op: 'review-1', binding: { headSha: sha, ...secret } } },
      { type: 'step-finished', op: 'review-1', result: { verdict: 'APPROVED', ...secret } },
      { type: 'outcome', outcome: { status: 'ready', reason: 'why', ...secret } },
    ].map((event, i) => ({ seq: i + 1, at, ...event, ...secret })) as unknown as RunEvent[];
    const recording = await recordingOf({ events, git });
    expect(recording).not.toContain('PRIVATE');
    expect(recording).not.toContain(at);
    expect(JSON.parse(recording)).toMatchObject({
      simulated: true,
      code: [{ sha, files: [{ path: 'a.js', text: 'text' }] }],
    });
  });

  it('refuses an event that the demo should not log', async () => {
    const events = [{ type: 'step-failed', seq: 1, at, op: 'x', reason: 'y' }] as RunEvent[];
    await expect(recordingOf({ events, git })).rejects.toThrow('step-failed');
  });
});
