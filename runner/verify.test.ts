import { describe, expect, it } from 'vitest';
import { start, verify } from './commands';
import { BRANCH, board, CHECK, plan, publish, reviewed, RUN, scene, TASK, verdictFile } from './testing/office';
import type { Scene } from './testing/office';

describe('verify after publication', () => {
  it('reports ready without starting an agent', async () => {
    const s = await reviewed();
    const sha = publish(s);
    expect(await verify(s.office, RUN)).toMatchObject({ status: 'ready', approvedSha: sha });
    expect(s.launches('builder') + s.launches('reviewer')).toBe(4);
    expect(s.lines.every((line) => !line.includes('READY') || line.startsWith('SIMULATED'))).toBe(true);
  });

  it.each<[string, (s: Scene, sha: string) => void, string, RegExp]>([
    ['another head', (s) => s.hub.commit(BRANCH, { 'src/more.txt': 'x' }), 'blocked', /did not produce/],
    ['a moved target branch', (s) => s.hub.commit('main', { 'README.md': 'x' }), 'blocked', /target branch moved/],
    ['a running check', (s, sha) => s.hub.checks.set(sha, { [CHECK]: null }), 'paused', /pending/],
    ['a skipped check', (s, sha) => s.hub.checks.set(sha, { [CHECK]: 'skipped' }), 'paused', /missing/],
    ['a failed check', (s, sha) => s.hub.checks.set(sha, { [CHECK]: 'failure' }), 'blocked', /failed/],
    ['a required check that never ran', (s, sha) => s.hub.checks.set(sha, { Other: 'success' }), 'paused', /missing/],
    ['a merge conflict', (s) => s.hub.openPr(1, BRANCH, { mergeable: false }), 'blocked', /conflicts/],
    ['an unknown merge state', (s) => s.hub.openPr(1, BRANCH, { mergeable: null }), 'paused', /worked out/],
    ['a draft', (s) => s.hub.openPr(1, BRANCH, { draft: true }), 'blocked', /draft/],
    ['a PR for another branch', (s) => s.hub.openPr(1, BRANCH, { base: 'other' }), 'blocked', /targets other/],
    ['a closed PR', (s) => s.hub.openPr(1, BRANCH, { open: false }), 'blocked', /closed/],
    ['a merged PR', (s) => s.hub.openPr(1, BRANCH, { open: false, merged: true }), 'merged', /merged/],
    ['a cancelled task', (s) => s.hub.commit('office/mailbox', { 'BOARD.md': board({ stage: 'cancelled', pr: 1 }) }), 'cancelled', /cancelled/],
    ['no answer from GitHub', (s) => { s.hub.offline = true; }, 'paused', /could not be verified/],
    ['plan text changed under the same revision', (s) => s.hub.commit('office/mailbox', { [`plans/${TASK}.md`]: plan('Something else.') }), 'blocked', /changed since it was approved/],
    ['a later verdict against the plan', (s) => s.hub.commit('office/mailbox', verdictFile({ sequence: 2, verdict: 'PLAN_CHANGES' } as object)), 'blocked', /asks for changes/],
    ['an edited verdict', (s) => s.hub.commit('office/mailbox', verdictFile({ note: 'edited' } as object)), 'blocked', /changed after it was published/],
    ['a published objection to this commit', (s, sha) => s.hub.commit('office/mailbox', verdictFile({ sequence: 2, kind: 'code', verdict: 'CHANGES', pr: 1, headSha: sha } as object)), 'blocked', /asks for changes on this commit/],
  ])('is not ready with %s', async (_, change, status, reason) => {
    const s = await reviewed();
    change(s, publish(s));
    const outcome = await verify(s.office, RUN);
    expect(outcome).toMatchObject({ status, reason: expect.stringMatching(reason) });
    expect(outcome.approvedSha).toBeUndefined();
    expect(s.launches('builder') + s.launches('reviewer')).toBe(4);
  });

  it('becomes ready again after a pause', async () => {
    const s = await reviewed();
    const sha = publish(s);
    s.hub.checks.set(sha, { [CHECK]: null });
    expect((await verify(s.office, RUN)).status).toBe('paused');
    s.hub.checks.set(sha, { [CHECK]: 'success' });
    expect((await verify(s.office, RUN)).status).toBe('ready');
  });

  it('notes other failed checks without waiting for them', async () => {
    const s = await reviewed();
    s.hub.checks.set(publish(s), { [CHECK]: 'success', Preview: 'failure' });
    expect((await verify(s.office, RUN)).status).toBe('ready');
    expect(JSON.stringify(s.events())).toContain('Preview: fail (not required)');
  });

  it('refuses a run without an approval', async () => {
    const s = scene({ review: 'process.exit(1)' });
    await start(s.office, s.runFile);
    await expect(verify(s.office, RUN)).rejects.toThrow('no approved commit');
  });
});
