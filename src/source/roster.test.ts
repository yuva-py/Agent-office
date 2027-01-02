import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TeamMember } from '../state/types';
import { deriveOfficeView } from '../state/view';
import type { OfficeView } from '../state/view';
import { renderDetailPanel } from '../ui/officePanel';
import base from './__fixtures__/base.json';
import { createLive } from './live';

const TEAM: TeamMember[] = [
  { id: 'dev-1', name: 'Sam', role: 'builder' },
  { id: 'dev-2', name: 'Sam', role: 'builder' },
  { id: 'qa-7', name: 'Rin', role: 'reviewer' },
  { id: 'lead', name: 'Maya', role: 'boss' },
];
const pr = base['/pulls/18'].body;
const AT = '2026-12-29T10:07:00Z';
const CODE = {
  task: 'T-1', sequence: 1, kind: 'code', pr: pr.number, headSha: pr.head.sha,
  baseSha: pr.base.sha, planRevision: 'p1', at: AT,
};

/** One task with PR #18, which passes, and any review files. */
async function read(
  task: object,
  { team, reviews = {} }: { team?: TeamMember[]; reviews?: Record<string, object> } = {},
) {
  const board = {
    id: 'T-1', doneWhen: 'Done', owner: 'dev-1', stage: 'review',
    branch: pr.head.ref, pr: pr.number, ...task,
  };
  const files = Object.entries({
    'BOARD.md': '```json\n' + JSON.stringify(board) + '\n```',
    ...Object.fromEntries(
      Object.entries(reviews).map(([path, review]) => [path, JSON.stringify(review)]),
    ),
  }).map(([path, body], i) => ({ path, body, type: 'blob', sha: String(i).padStart(40, '0') }));
  const recorded: Record<string, { body: unknown }> = base;
  const reads: string[] = [];
  const live = createLive(
    { mailboxBranch: 'office/mailbox', expectedChecks: ['Unit tests'], team },
    {
      now: () => new Date(AT),
      fetch: async (input) => {
        const path = String(input).replace('/auth/repos/demo/office', '');
        reads.push(path);
        if (path.startsWith('/git/trees/')) return Response.json({ tree: files });
        const file = files.find(({ sha }) => path === `/git/blobs/${sha}`);
        if (file) return new Response(file.body);
        const hit = recorded[path];
        return hit ? Response.json(hit.body) : new Response(null, { status: 404 });
      },
    },
  );
  live.choose('demo/office');
  await live.refresh();
  return { view: deriveOfficeView(live.current()), reads };
}

describe('Live with a configured team', () => {
  it('reads nothing with a team that cannot be used, and shows nobody else’s names', async () => {
    const { view, reads } = await read({}, { team: TEAM.slice(0, 3) });
    expect(reads).toEqual([]);
    expect(view.queueUnavailable).toBe(true);
    expect(view.refreshError).toBe(
      'The team cannot be used: it needs exactly one boss, not 0.',
    );
    expect(view.desks.map(({ deskId }) => deskId)).toEqual(['meeting-table', 'boss-office']);
    expect(view.reviewerName).toBe('the reviewer');
  });

  it('keeps two builders with the same name apart', async () => {
    const blocker = { owner: 'dev-1', question: 'Ship?', since: AT };
    const { view } = await read(
      { owner: 'dev-2', stage: 'blocked', blocker },
      { team: TEAM },
    );
    expect(view.desksById['dev-1']!.task).toBeNull();
    // The other Sam decides, so the owner waits instead of being asked
    expect(view.desksById['dev-2']!.nextAction).toBe("Waiting for Sam's decision (0m).");
  });

  it.each([
    ['lead', 1, 0],
    ['qa-7', 0, 1],
    ['dev-1', 0, 0],
  ])('routes a decision for %s', async (owner, decisions, reviews) => {
    const { view } = await read(
      { stage: 'blocked', blocker: { owner, question: 'Ship?', since: AT } },
      { team: TEAM },
    );
    expect(view.flaggedTasks).toEqual([]);
    expect(view.decisionsNeeded).toHaveLength(decisions);
    expect(view.waitingForAstra).toHaveLength(reviews);
  });

  it.each([
    ['a removed builder', 'dev-9'],
    ['the reviewer', 'qa-7'],
    ['a name instead of an ID', 'Sam'],
  ])('flags a task owned by %s for the boss, on nobody’s desk', async (_, owner) => {
    const { view } = await read({ owner }, { team: TEAM });
    expect(view.flaggedTasks).toEqual([
      { taskId: 'T-1', reason: 'owner is missing or invalid' },
    ]);
    for (const id of ['dev-1', 'dev-2', 'qa-7']) {
      expect(view.desksById[id]!.task).toBeNull();
    }
    expect(view.desksById['boss-office']).toMatchObject({
      flaggedInvalid: true, nextPerson: 'Maya', roomBubble: 'Invalid T-1',
    });
  });

  it('flags a verdict filed under the reviewer but signed by someone else', async () => {
    const { view } = await read({}, {
      team: TEAM,
      reviews: { 'reviews/qa-7/T-1/1.json': { ...CODE, verdict: 'APPROVED', reviewer: 'astra' } },
    });
    expect(view.flaggedTasks[0]?.reason).toContain('was not reviewed by qa-7');
    expect(view.readyToInspect).toEqual([]);
  });

  it('asks the new reviewer again after a former one requested changes', async () => {
    const reviews = {
      'reviews/old-qa/T-1/1.json': { ...CODE, verdict: 'CHANGES', reviewer: 'old-qa' },
    };
    const { view } = await read({}, { team: TEAM, reviews });
    expect(view.waitingForAstra).toMatchObject([{ taskId: 'T-1', nextPerson: 'Rin' }]);

    // The new reviewer is not credited with a request they never made
    const { view: changes } = await read({ stage: 'changes' }, { team: TEAM, reviews });
    expect(changes.desksById['dev-1']).toMatchObject({ nextPerson: 'Sam', nextRole: 'builder' });
    expect(changes.desksById['dev-1']!.nextAction).toMatch(/^Changes were requested on /);
  });
});

/** Just enough of a page to read what the desk panel prints. */
class FakeElement {
  dataset = {};
  own = '';
  children: (FakeElement | string)[] = [];
  set textContent(value: string) {
    this.own = value;
  }
  append(...nodes: (FakeElement | string)[]) {
    this.children.push(...nodes);
  }
  replaceChildren() {
    this.children = [];
  }
  setAttribute() {}
  addEventListener() {}
  lines(): string[] {
    const inner = this.children.flatMap((child) =>
      typeof child === 'string' ? [child] : child.lines(),
    );
    return this.own ? [this.own, ...inner] : inner;
  }
}

function blockerFact(view: OfficeView, deskId: string): string | undefined {
  vi.stubGlobal('document', { createElement: () => new FakeElement() });
  const panel = new FakeElement();
  renderDetailPanel(
    panel as unknown as HTMLElement,
    view,
    view.desksById[deskId]!,
    () => {},
  );
  const lines = panel.lines();
  const at = lines.indexOf('Blocker');
  return at < 0 ? undefined : lines[at + 1];
}

describe('Blocker details in the desk panel', () => {
  afterEach(() => vi.unstubAllGlobals());

  const blocked = (owner: unknown) => ({
    stage: 'blocked',
    blocker: { owner, question: 'Ship?', since: AT },
  });

  it('shows the current name of a renamed boss, not their ID', async () => {
    const team = TEAM.map((m) => (m.id === 'lead' ? { ...m, name: 'Mai' } : m));
    const { view } = await read(blocked('lead'), { team });
    expect(view.desksById['dev-1']!.nextAction).toContain('Mai');
    expect(blockerFact(view, 'dev-1')).toBe('Mai: Ship?');
  });

  it.each([
    ['a removed member', 'old-lead', 'old-lead (not on the team): Ship?'],
    ['a pilot name outside the team', 'Yuvaraj', 'Yuvaraj (not on the team): Ship?'],
    ['no owner at all', undefined, 'Nobody named: Ship?'],
  ])('never credits the boss with a blocker of %s', async (_, owner, fact) => {
    const { view } = await read(blocked(owner), { team: TEAM });
    expect(blockerFact(view, 'dev-1')).toBe(fact);
    expect(view.flaggedTasks).toEqual([
      { taskId: 'T-1', reason: 'blocker.owner is missing or invalid' },
    ]);
    expect(view.decisionsNeeded).toEqual([]);
  });

  it('keeps an unknown owner unresolved for the pilot team too', async () => {
    const { view } = await read({ owner: 'builder', ...blocked('Mira') });
    expect(blockerFact(view, 'builder')).toBe('Mira (not on the team): Ship?');
  });
});

describe('Live without a team', () => {
  it('keeps the pilot team, its review folder and the names in older blockers', async () => {
    const reviews = {
      'reviews/astra/T-1/1.json': { ...CODE, kind: 'plan', verdict: 'PLAN_OK', reviewer: 'astra' },
      'reviews/astra/T-1/2.json': { ...CODE, sequence: 2, verdict: 'APPROVED', reviewer: 'astra' },
    };
    const { view } = await read({ owner: 'builder', planRevision: 'p1' }, { reviews });
    expect(view.readyToInspect).toMatchObject([{ nextPerson: 'Yuvaraj' }]);
    expect(view.desksById['builder']!.approval.label).toMatch(/by Astra$/);

    const blocker = { owner: 'Yuvaraj', question: 'Ship?', since: AT };
    const blocked = await read({ owner: 'builder', stage: 'blocked', blocker });
    expect(blocked.view.decisionsNeeded).toMatchObject([{ nextPerson: 'Yuvaraj' }]);
  });
});
