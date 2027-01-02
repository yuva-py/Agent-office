import { describe, expect, it } from 'vitest';
import { createGitHubSource } from '../src/source/github';
import { deriveOfficeView } from '../src/state/view';
import { verify } from './commands';
import { BLOCKER, board, BRANCH, CHECK, plan, publish, reviewed, RUN, TASK, verdictFile } from './testing/office';
import type { Scene } from './testing/office';

type Change = { sequence: number } & Record<string, unknown>;

/** A run that ended well, its PR, and the published approval of the same commit. */
async function published() {
  const s = await reviewed();
  const headSha = publish(s);
  const approval = {
    sequence: 2, kind: 'code', verdict: 'APPROVED', pr: 1, headSha, baseSha: s.hub.tip('main')!,
  };
  s.hub.commit('office/mailbox', verdictFile(approval));
  return { s, headSha, approval };
}
type Published = Awaited<ReturnType<typeof published>>;

/** The same made-up GitHub, read by the office and by the runner. */
async function bothSee({ hub, office }: Scene) {
  const [owner = '', repo = ''] = hub.repo.split('/');
  const source = createGitHubSource(
    { owner, repo, mailboxBranch: 'office/mailbox', expectedChecks: [CHECK] },
    { fetch: hub.fetch },
  );
  const { readyToInspect } = deriveOfficeView(await source.refresh());
  const { status } = await verify(office, RUN);
  return { office: readyToInspect.length === 1, runner: status };
}

const onBoard = (change: object) => ({ s }: Published) =>
  s.hub.commit('office/mailbox', { 'BOARD.md': board({ stage: 'review', pr: 1, ...change }) });
const publishVerdict = ({ hub }: Scene, change: Change) =>
  hub.commit('office/mailbox', verdictFile(change));
const newVerdict = (change: Change) => ({ s }: Published) => publishVerdict(s, change);
const onPr = (change: object) => ({ s }: Published) => s.hub.openPr(1, BRANCH, change);

describe('the office and the runner on the same repository', () => {
  it.each(['plan', 'building', 'review'])('both call it ready in the stage %s', async (stage) => {
    const all = await published();
    onBoard({ stage })(all);
    expect(await bothSee(all.s)).toEqual({ office: true, runner: 'ready' });
  });

  it.each<[string, (all: Published) => unknown, string]>([
    ['the target moved', ({ s }) => s.hub.commit('main', { 'README.md': 'x' }), 'blocked'],
    ['the task is on hold in review', onBoard({ blocker: BLOCKER }), 'paused'],
    ['the hold names a stranger', onBoard({ blocker: { ...BLOCKER, owner: 'zoe' } }), 'blocked'],
    ['the task is blocked', onBoard({ stage: 'blocked', blocker: BLOCKER }), 'paused'],
    ['the board says todo', onBoard({ stage: 'todo' }), 'blocked'],
    ['the board says tests', onBoard({ stage: 'tests' }), 'blocked'],
    ['the plan has a new revision', onBoard({ planRevision: 'p2' }), 'blocked'],
    ['the plan was rejected later', newVerdict({ sequence: 3, verdict: 'PLAN_CHANGES' }), 'blocked'],
    ['the new plan is approved, but not the code for it', (all) => {
      all.s.hub.commit('office/mailbox', { [`plans/${TASK}.md`]: plan('Again.', 'p2') });
      newVerdict({ sequence: 3, planRevision: 'p2' })(all);
      onBoard({ planRevision: 'p2' })(all);
    }, 'blocked'],
    ['the code was rejected later', (all) =>
      newVerdict({ ...all.approval, sequence: 3, verdict: 'CHANGES' })(all), 'blocked'],
    ['the branch has another commit', ({ s }) => s.hub.commit(BRANCH, { 'src/more.txt': 'x' }), 'blocked'],
    ['the PR is a draft', onPr({ draft: true }), 'blocked'],
    ['the PR has conflicts', onPr({ mergeable: false }), 'blocked'],
    ['the PR is closed', onPr({ open: false }), 'blocked'],
    ['GitHub does not answer', ({ s }) => { s.hub.offline = true; }, 'paused'],
  ])('neither calls it ready when %s', async (_, change, runner) => {
    const all = await published();
    change(all);
    expect(await bothSee(all.s)).toEqual({ office: false, runner });
  });

  it('only the runner knows the target of its own review when the verdict names none', async () => {
    const { s, approval } = await published();
    publishVerdict(s, { ...approval, baseSha: undefined });
    expect(await bothSee(s)).toEqual({ office: false, runner: 'ready' });
  });
});

// Agreed limits of the office. A change here should be made on purpose
describe('what only the runner notices', () => {
  it('is another plan text under the same revision', async () => {
    const { s } = await published();
    s.hub.commit('office/mailbox', { [`plans/${TASK}.md`]: plan('Something else.') });
    expect(await bothSee(s)).toEqual({ office: true, runner: 'blocked' });
  });

  it('is a required check from another app, until T-019B', async () => {
    const { s, headSha } = await published();
    s.hub.checks.set(headSha, { [CHECK]: { conclusion: 'success', app: 'other-app' } });
    expect(await bothSee(s)).toEqual({ office: true, runner: 'paused' });
  });
});
