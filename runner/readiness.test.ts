import { describe, expect, it } from 'vitest';
import { createGitHubSource } from '../src/source/github';
import type { CheckEntry } from '../src/state/checks';
import { deriveOfficeView } from '../src/state/view';
import { verify } from './commands';
import { BLOCKER, board, BRANCH, CHECK, plan, publish, reviewed, RUN, TASK, verdictFile } from './testing/office';
import type { Scene } from './testing/office';
import type { FakeCheck, FakeConclusion } from './sim/hub';

type Change = { sequence: number } & Record<string, unknown>;

/** A run that ended well, its PR, and the published approval of the same commit. */
async function published(requiredChecks: CheckEntry[] = [CHECK]) {
  const s = await reviewed({ settings: { requiredChecks } });
  const headSha = publish(s);
  const approval = {
    sequence: 2, kind: 'code', verdict: 'APPROVED', pr: 1, headSha, baseSha: s.hub.tip('main')!,
  };
  s.hub.commit('office/mailbox', verdictFile(approval));
  return { s, headSha, approval };
}
type Published = Awaited<ReturnType<typeof published>>;

/** The same made-up GitHub, read by the office and by the runner. */
async function bothSee({ hub, office }: Scene, expectedChecks: CheckEntry[] = [CHECK]) {
  const [owner = '', repo = ''] = hub.repo.split('/');
  const source = createGitHubSource(
    { owner, repo, mailboxBranch: 'office/mailbox', expectedChecks },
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
/** The same number as an existing file, spelled 001.json instead of 1.json. */
const secondFile = (change: Change) => ({
  [`reviews/astra/${TASK}/00${change.sequence}.json`]: Object.values(verdictFile(change))[0]!,
});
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
    ['two files share the number of the code verdict', ({ s, approval }) =>
      s.hub.commit('office/mailbox', secondFile({ ...approval, verdict: 'CHANGES' })), 'blocked'],
    ['two files share the number of the plan verdict', ({ s }) =>
      s.hub.commit('office/mailbox', secondFile({ sequence: 1, verdict: 'PLAN_CHANGES' })), 'blocked'],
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

describe('one padded verdict file per number', () => {
  const rename = ({ hub }: Scene, change: Change) =>
    hub.commit('office/mailbox', {
      [`reviews/astra/${TASK}/${change.sequence}.json`]: null, ...secondFile(change),
    });

  it('counts for both as a code verdict', async () => {
    const { s, approval } = await published();
    rename(s, approval);
    expect(await bothSee(s)).toEqual({ office: true, runner: 'ready' });
  });

  it('is refused by the runner as a plan verdict, which looks only for 1.json', async () => {
    const { s } = await published();
    rename(s, { sequence: 1 });
    expect(await bothSee(s)).toEqual({ office: true, runner: 'blocked' });
  });
});

// Agreed limits of the office. A change here should be made on purpose
describe('what only the runner notices', () => {
  it('is another plan text under the same revision', async () => {
    const { s } = await published();
    s.hub.commit('office/mailbox', { [`plans/${TASK}.md`]: plan('Something else.') });
    expect(await bothSee(s)).toEqual({ office: true, runner: 'blocked' });
  });
});

describe('the office and the runner on the same check results', () => {
  const app = (id: unknown, slug = 'some-ci') => ({ id, slug });
  const by = (conclusion: FakeConclusion, who: unknown = 15368) =>
    ({ conclusion, app: who === null ? null : app(who) }) as FakeCheck;
  const second = `${CHECK}#2`;
  const other = { name: CHECK, appId: 77 };

  it.each<[string, Record<string, FakeCheck>, string, CheckEntry[]?]>([
    ['GitHub Actions passes', { [CHECK]: 'success' }, 'ready'],
    ['its app was renamed', { [CHECK]: by('success') }, 'ready'],
    ['it passes twice', { [CHECK]: 'success', [second]: 'success' }, 'ready'],
    ['another app fails the same name', { [CHECK]: 'success', [second]: by('failure', 77) }, 'ready'],
    ['another app still runs the same name', { [CHECK]: 'success', [second]: by(null, 77) }, 'ready'],
    ['a check that is not required fails', { [CHECK]: 'success', Lint: 'failure' }, 'ready'],
    ['a check that is not required still runs', { [CHECK]: 'success', Lint: by(null, 77) }, 'ready'],
    ['a check that is not required is skipped', { [CHECK]: 'success', Deploy: 'skipped' }, 'ready'],
    ['a check that is not required is neutral', { [CHECK]: 'success', Lint: by('neutral', 77) }, 'ready'],
    ['another app skips the same name', { [CHECK]: 'success', [second]: by('skipped', 77) }, 'ready'],
    ['the name is a list', { [CHECK]: { conclusion: 'success', app: app(15368), name: [CHECK] } }, 'paused'],
    ['another result has no name', { [CHECK]: 'success', Lint: { conclusion: 'success', app: app(77), name: null } }, 'paused'],
    ['another trusted app passes', { [CHECK]: by('success', 77) }, 'ready', [other]],
    ['both trusted apps pass', { [CHECK]: 'success', [second]: by('success', 77) }, 'ready', [CHECK, other]],
    ['only another app passes', { [CHECK]: by('success', 77) }, 'paused'],
    ['another app uses the slug', { [CHECK]: { conclusion: 'success', app: app(77, 'github-actions') } }, 'paused'],
    ['the app has no ID', { [CHECK]: { conclusion: 'success', app: app(undefined, 'github-actions') } }, 'paused'],
    ['the ID is text', { [CHECK]: by('success', '15368') }, 'paused'],
    ['no app is named', { [CHECK]: by('success', null) }, 'paused'],
    ['another app is trusted for it', { [CHECK]: 'success' }, 'paused', [other]],
    ['one of two trusted apps is missing', { [CHECK]: 'success' }, 'paused', [CHECK, other]],
    ['one of two trusted apps fails', { [CHECK]: 'success', [second]: by('failure', 77) }, 'blocked', [CHECK, other]],
    ['GitHub Actions fails, another app passes', { [CHECK]: 'failure', [second]: by('success', 77) }, 'blocked'],
    ['it passes and fails', { [CHECK]: 'success', [second]: 'failure' }, 'blocked'],
    ['it passes and still runs', { [CHECK]: 'success', [second]: null }, 'paused'],
    ['it passes and is skipped', { [CHECK]: 'success', [second]: 'skipped' }, 'paused'],
    ['it is skipped', { [CHECK]: 'skipped' }, 'paused'],
    ['it is neutral', { [CHECK]: 'neutral' }, 'paused'],
    ['nothing is reported', {}, 'paused'],
  ])('agree when %s', async (_, checks, runner, rules = [CHECK]) => {
    const { s, headSha } = await published(rules);
    s.hub.checks.set(headSha, checks);
    expect(await bothSee(s, rules)).toEqual({ office: runner === 'ready', runner });
  });

  it.each([1, -1])('agree that a list with a total that is off by %i proves nothing', async (unlisted) => {
    const { s } = await published();
    s.hub.unlisted = unlisted;
    expect(await bothSee(s)).toEqual({ office: false, runner: 'paused' });
  });
});
