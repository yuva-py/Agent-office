import { describe, expect, it } from 'vitest';
import base from '../../../src/source/__fixtures__/base.json';
import { createLive } from '../../../src/source/live';
import type { BoardStage, Verdict } from '../../../src/state/types';
import { deriveOfficeView, type OfficeView } from '../../../src/state/view';

// Builder: add optional GitHubConfig.team, passed through createLive in memory.
// IDs match board owners, blocker owners, review folders and verdicts.
// Names are for display. Keep the pilot team as the default when omitted.
const team = [
  { id: 'builder', name: 'Sam', role: 'builder' },
  { id: 'dev-2', name: 'Bo', role: 'builder' },
  { id: 'dev-3', name: 'Luz', role: 'builder' },
  { id: 'qa-7', name: 'Rin', role: 'reviewer' },
  { id: 'lead', name: 'Maya', role: 'boss' },
] as const;

const pr = base['/pulls/18'].body;
const at = '2026-12-29T10:07:00Z';
const acceptedPlan: Verdict = {
  task: 'T-008', sequence: 1, kind: 'plan', verdict: 'PLAN_OK',
  planRevision: 'p1', reviewer: 'qa-7', publishedBy: 'lead', at,
};
const approval: Verdict & { baseSha: string } = {
  baseSha: pr.base.sha, planRevision: 'p1',
  task: 'T-008', sequence: 2, kind: 'code', verdict: 'APPROVED',
  pr: pr.number, headSha: pr.head.sha, reviewer: 'qa-7', publishedBy: 'lead', at,
};

function deskFor(view: OfficeView, id: string) {
  return view.desks.find(desk => desk.deskId === id);
}

// Use the recorded passing PR and checks, with a small mailbox of our own.
async function office({
  owner = 'builder', stage = 'review', reviews = [], rename = {},
}: {
  owner?: string;
  stage?: BoardStage;
  reviews?: Verdict[];
  rename?: Record<string, string>;
} = {}) {
  const config = {
    mailboxBranch: 'office/mailbox',
    expectedChecks: ['Unit tests', 'Acceptance tests'],
    team: team.map(m => ({ ...m, name: rename[m.id] ?? m.name })),
  };
  const task = {
    id: 'T-008', title: 'Roster', doneWhen: 'Follow the team', owner, stage,
    branch: pr.head.ref, pr: stage === 'review' ? pr.number : null, planRevision: 'p1',
    blocker: stage === 'blocked' ? { owner: 'lead', question: 'Ship?', since: at } : null,
  };
  const files: Record<string, string> = {
    'BOARD.md': ['```json', JSON.stringify(task), '```'].join('\n'),
  };
  for (const review of reviews) {
    files[`reviews/${review.reviewer}/T-008/${review.sequence}.json`] = JSON.stringify(review);
  }
  const tree = Object.keys(files).map((path, i) => ({
    path, type: 'blob', sha: String(i + 1).padStart(40, '0'),
  }));
  const recorded: Record<string, { body: unknown }> = {
    ...base,
    ['/git/ref/heads/' + pr.base.ref]: { body: { object: { sha: pr.base.sha } } },
    [`/git/ref/heads/${task.branch}`]: { body: { object: { sha: pr.head.sha } } },
  };
  const live = createLive(config, {
    now: () => new Date(at),
    fetch: async input => {
      const path = String(input).replace('/auth/repos/demo/office', '');
      if (path.startsWith('/git/trees/')) return Response.json({ truncated: false, tree });
      const file = tree.find(f => path === '/git/blobs/' + f.sha);
      if (file) return new Response(files[file.path]);
      const hit = recorded[path];
      return hit ? Response.json(hit.body) : new Response(null, { status: 404 });
    },
  });
  live.choose('demo/office');
  await live.refresh();
  const state = live.current();
  expect(state.refresh.status).toBe('ok');
  return deriveOfficeView(state);
}

describe('T-008 — configured identities', () => {
  it('assigns work to a third builder by ID and keeps it through a rename', async () => {
    for (const name of ['Luz', 'Lucia']) {
      const view = await office({ owner: 'dev-3', stage: 'building', rename: { 'dev-3': name } });
      expect(view.flaggedTasks).toEqual([]);
      expect(deskFor(view, 'dev-3')).toMatchObject({
        task: { id: 'T-008', owner: 'dev-3' }, nextPerson: name, activity: 'typing',
      });
      expect(view.desksById.builder.task).toBeNull();
    }
  });

  it.each(['tests', 'plan', 'review'] as const)('routes the %s stage to the configured reviewer', async stage => {
    const view = await office({ stage });
    expect(view.desksById.builder.nextPerson).toBe('Rin');
    expect(view.desksById.builder.nextAction).toContain('Rin');
    const queue = [{ taskId: 'T-008', deskId: 'builder', nextPerson: 'Rin' }];
    expect(deskFor(view, 'qa-7')).toMatchObject({
      activity: 'walking-to-review', task: { id: 'T-008' }, queueItems: queue,
    });
    expect(view.desksById['meeting-table'].queueItems).toMatchObject(queue);
    for (const desk of view.desks) {
      expect([desk.nextAction, desk.roomBubble, desk.nextPerson].join(' ')).not.toMatch(/Astra|Yuvaraj/i);
    }
  });

  it('keeps the approval and updates its credit when the reviewer is renamed', async () => {
    for (const name of ['Rin', 'Ren']) {
      const view = await office({ reviews: [acceptedPlan, approval], rename: { 'qa-7': name } });
      const desk = view.desksById.builder;
      expect(desk.approval.status).toBe('approved-current');
      expect(desk.approval.latestApproved?.reviewer).toBe('qa-7');
      expect(desk.approval.label).toContain(name);
      expect(view.readyToInspect).toMatchObject([{ taskId: 'T-008', nextPerson: 'Maya' }]);
    }
  });

  it('does not count a former reviewer’s approval even on the exact head', async () => {
    const view = await office({ reviews: [acceptedPlan, { ...approval, reviewer: 'astra' }] });
    expect(view.readyToInspect).toEqual([]);
    expect(view.desksById.builder.nextPerson).toBe('Rin');
  });

  it('returns a plan to its owner when the configured reviewer requests changes', async () => {
    const view = await office({ stage: 'plan', reviews: [{
      task: 'T-008', sequence: 1, kind: 'plan', verdict: 'PLAN_CHANGES',
      planRevision: 'p1', reviewer: 'qa-7', publishedBy: 'lead', at,
    }] });
    expect(view.desksById.builder.nextPerson).toBe('Sam');
    expect(view.desksById.builder.nextAction).toContain('Rin');
    expect(view.desksById['meeting-table'].queueItems).toEqual([]);
  });

  it('returns later CHANGES to the renamed owner and names the reviewer', async () => {
    const changes: Verdict = { ...approval, sequence: 3, verdict: 'CHANGES' };
    const view = await office({ reviews: [acceptedPlan, approval, changes], rename: { builder: 'Sunny' } });
    const desk = view.desksById.builder;
    expect(desk.approval.status).toBe('overridden-by-changes');
    expect(desk.nextPerson).toBe('Sunny');
    expect(desk.nextAction).toContain('Rin');
    expect(view.readyToInspect).toEqual([]);
  });

  it('sends a new push back to the configured reviewer', async () => {
    const view = await office({ reviews: [acceptedPlan, { ...approval, headSha: 'a'.repeat(40) }] });
    expect(view.desksById.builder.approval.status).toBe('superseded-by-push');
    expect(deskFor(view, 'qa-7')).toMatchObject({
      activity: 'walking-to-review', nextPerson: 'Rin',
      nextAction: expect.stringContaining(pr.head.sha.slice(0, 7)),
    });
    expect(view.readyToInspect).toEqual([]);
  });

  it('keeps a blocked decision with the same boss after a rename', async () => {
    const view = await office({ stage: 'blocked', rename: { lead: 'Mai' } });
    expect(view.flaggedTasks).toEqual([]);
    expect(view.desksById.builder.nextAction).toContain('Mai');
    expect(view.decisionsNeeded).toMatchObject([{ taskId: 'T-008', nextPerson: 'Mai' }]);
  });
});
