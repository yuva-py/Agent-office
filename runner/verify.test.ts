import { describe, expect, it } from 'vitest';
import { start, verify } from './commands';
import type { Office } from './commands';
import type { FakeApp, FakeCheck } from './sim/hub';
import { BLOCKER, board, BRANCH, CHECK, plan, publish, reviewed, RUN, scene, TASK, verdictFile } from './testing/office';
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
    expect(JSON.stringify(s.events())).toContain('Preview: fail from GitHub Actions (not required)');
  });

  it('refuses a run without an approval', async () => {
    const s = scene({ review: 'process.exit(1)' });
    await start(s.office, s.runFile);
    await expect(verify(s.office, RUN)).rejects.toThrow('no approved commit');
  });
});

describe('a GitHub that contradicts itself', () => {
  /** The API shows `sha` for a ref. With `reads`, only that often. */
  function lag(s: Scene, ref: string, sha: string, reads = Infinity): Office {
    s.hub.lag.set(ref, sha);
    let left = reads;
    return {
      ...s.office,
      fetch: (input, init) => {
        if (/\/pulls\//.test(String(input)) && left-- <= 0) s.hub.lag.delete(ref);
        return s.hub.fetch(input, init);
      },
    };
  }

  it('is never ready while the API shows an older PR head than Git', async () => {
    const s = await reviewed();
    const sha = publish(s);
    s.hub.commit(BRANCH, { 'src/more.txt': 'x' });
    const outcome = await verify(lag(s, 'refs/pull/1/head', sha), RUN);
    expect(outcome).toMatchObject({ status: 'paused', reason: expect.stringContaining('kept changing') });
    expect(outcome.approvedSha).toBeUndefined();
  });

  it('looks again when the API catches up', async () => {
    const s = await reviewed();
    const sha = publish(s);
    const older = s.hub.git(['rev-parse', `${sha}^`]);
    // Each look reads the PR twice
    expect(await verify(lag(s, 'refs/pull/1/head', older, 2), RUN)).toMatchObject({
      status: 'ready', approvedSha: sha,
    });
  });

  it('does not use an older board than Git has', async () => {
    const s = await reviewed();
    publish(s);
    const older = s.hub.tip('office/mailbox')!;
    s.hub.commit('office/mailbox', { 'BOARD.md': board({ stage: 'cancelled', pr: 1 }) });
    expect((await verify(lag(s, 'refs/heads/office/mailbox', older), RUN)).status).toBe('paused');
  });
});

describe('the board after a review', () => {
  const change = (s: Scene, record: object) =>
    s.hub.commit('office/mailbox', { 'BOARD.md': board({ stage: 'review', pr: 1, ...record }) });

  it.each(['plan', 'building', 'changes', 'review'])('allows the working stage %s', async (stage) => {
    const s = await reviewed();
    publish(s);
    change(s, { stage });
    expect((await verify(s.office, RUN)).status).toBe('ready');
  });

  it.each<[string, object, string, RegExp]>([
    ['on hold', { stage: 'blocked', blocker: BLOCKER }, 'paused', /on hold: Which way\?/],
    ['on hold without a reason', { stage: 'blocked' }, 'paused', /on hold/],
    ['in review with an open question', { blocker: BLOCKER }, 'paused', /on hold: Which way\?/],
    ['in review with an unreadable blocker', { blocker: 'wait' }, 'blocked', /blocker/],
    ['given to another builder', { owner: 'second-builder' }, 'blocked', /second-builder/],
    ['not started any more', { stage: 'todo' }, 'blocked', /todo/],
  ])('is not ready when the task is %s', async (_, record, status, reason) => {
    const s = await reviewed();
    publish(s);
    change(s, record);
    const outcome = await verify(s.office, RUN);
    expect(outcome).toMatchObject({ status, reason: expect.stringMatching(reason) });
    expect(outcome.approvedSha).toBeUndefined();
  });

  it('is ready again once the hold is lifted', async () => {
    const s = await reviewed();
    publish(s);
    change(s, { stage: 'blocked', blocker: BLOCKER });
    expect((await verify(s.office, RUN)).status).toBe('paused');
    change(s, {});
    expect((await verify(s.office, RUN)).status).toBe('ready');
  });
});

describe('published code verdicts', () => {
  const code = (sequence: number, value: string, headSha: string, pr = 1) =>
    verdictFile({ sequence, kind: 'code', verdict: value, pr, headSha } as object);

  it('keeps an objection to this commit when a later verdict is about another one', async () => {
    const s = await reviewed();
    const sha = publish(s);
    s.hub.commit('office/mailbox', code(2, 'CHANGES', sha));
    expect((await verify(s.office, RUN)).status).toBe('blocked');
    const other = s.hub.commit(BRANCH, { 'src/more.txt': 'x' });
    s.hub.commit('office/mailbox', code(3, 'APPROVED', other));
    s.hub.move(BRANCH, sha);
    expect(await verify(s.office, RUN)).toMatchObject({
      status: 'blocked', reason: expect.stringContaining('verdict 2'),
    });
    s.hub.commit('office/mailbox', code(4, 'APPROVED', sha, 2));
    expect((await verify(s.office, RUN)).status).toBe('blocked');
    s.hub.commit('office/mailbox', code(5, 'APPROVED', sha.toUpperCase()));
    expect((await verify(s.office, RUN)).status).toBe('ready');
  });

  it('ignores an objection to another PR', async () => {
    const s = await reviewed();
    s.hub.commit('office/mailbox', code(2, 'CHANGES', publish(s), 2));
    expect((await verify(s.office, RUN)).status).toBe('ready');
  });
});

describe('who reports a required check', () => {
  const report = async (checks: Record<string, FakeCheck>) => {
    const s = await reviewed();
    s.hub.checks.set(publish(s), checks);
    return { outcome: await verify(s.office, RUN), log: JSON.stringify(s.events()) };
  };

  it.each<[string, FakeApp, string]>([
    ['another app', 'other-app', 'other-app (app 999)'],
    ['an app without a slug', { id: 77 }, 'app 77'],
    ['nobody', null, 'an unnamed app'],
  ])(
    'does not accept a pass from %s',
    async (_, app, reporter) => {
      const { outcome, log } = await report({ [CHECK]: { conclusion: 'success', app } });
      expect(outcome).toMatchObject({ status: 'paused', reason: expect.stringContaining('missing') });
      expect(outcome.approvedSha).toBeUndefined();
      expect(log).toContain(`pass from ${reporter} (not trusted for it)`);
    },
  );

  it('accepts GitHub Actions, whatever another app says under the same name', async () => {
    const passed = { conclusion: 'success', app: 'github-actions' } as const;
    const { outcome } = await report({ [CHECK]: passed, [`${CHECK}#2`]: { conclusion: 'failure', app: 'other-app' } });
    expect(outcome.status).toBe('ready');
  });

  it('needs every result of GitHub Actions to pass', async () => {
    const { outcome } = await report({ [CHECK]: 'success', [`${CHECK}#2`]: 'failure' });
    expect(outcome.status).toBe('blocked');
  });
});
