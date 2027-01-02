import { describe, expect, it } from 'vitest';
import type { AgentAdapter } from './agents/types';
import { resume, start, verify } from './commands';
import type { Office } from './commands';
import { fakeAgent } from './sim/fakeAgent';
import { listRuns, lockHome } from './store/home';
import { BLOCKER, board, BRANCH, plan, publish, reviewed, RUN, scene, TASK, verdictFile } from './testing/office';
import type { Scene } from './testing/office';

describe('what start refuses', () => {
  const refused = async (s: Scene, reason: RegExp, office: Partial<Office> = {}) => {
    await expect(start({ ...s.office, ...office }, s.runFile)).rejects.toThrow(reason);
    expect(s.launches('builder')).toBe(0);
    expect(listRuns(s.office.home)).toEqual([]);
  };

  it.each<[string, (s: Scene) => void, RegExp]>([
    ['no plan verdict', (s) => s.hub.commit('office/mailbox', { [`reviews/astra/${TASK}/1.json`]: null }), /no PLAN_OK/],
    ['another plan revision on the board', (s) => s.hub.commit('office/mailbox', { 'BOARD.md': board({ planRevision: 'p2' }) }), /the board names p2/],
    ['a plan that names another revision', (s) => {
      s.hub.commit('office/mailbox', { [`plans/${TASK}.md`]: plan('x', 'p9'), [`reviews/astra/${TASK}/1.json`]: null });
      s.hub.commit('office/mailbox', verdictFile({ sequence: 2 }));
    }, /does not say that it is revision p1/],
    ['a task that is not on the board', (s) => s.hub.commit('office/mailbox', { 'BOARD.md': board({ id: 'T-999' }) }), /not on the board/],
    ['a task of somebody else', (s) => s.hub.commit('office/mailbox', { 'BOARD.md': board({ owner: 'second-builder' }) }), /gives T-100 to/],
    ['a branch without the newest main', (s) => {
      s.hub.move(BRANCH, s.hub.tip('main')!);
      s.hub.commit('main', { 'README.md': 'newer' });
    }, /does not contain the newest main/],
    ['a task on hold', (s) => s.hub.commit('office/mailbox', { 'BOARD.md': board({ blocker: BLOCKER }) }), /on hold/],
    ['a PR head that only Git shows', (s) => {
      const older = s.hub.commit('main', { 'README.md': 'newer' });
      s.hub.move(BRANCH, older);
      s.hub.openPr(1, BRANCH);
      s.hub.commit(BRANCH, { 'src/other.txt': 'x' });
      s.hub.commit('office/mailbox', { 'BOARD.md': board({ pr: 1 }) });
      s.hub.lag.set('refs/pull/1/head', older);
    }, /kept changing/],
    ['a branch that only Git shows', (s) => {
      s.hub.move(BRANCH, s.hub.tip('main')!);
      s.hub.commit(BRANCH, { 'src/other.txt': 'x' });
      s.hub.lag.set(`refs/heads/${BRANCH}`, s.hub.tip('main')!);
    }, /kept changing/],
    ['an unreachable GitHub', (s) => { s.hub.offline = true; }, /could not be verified/],
  ])('refuses %s', async (_, change, reason) => {
    const s = scene();
    change(s);
    await refused(s, reason);
  });

  it('starts nothing for a cancelled task', async () => {
    const s = scene();
    s.hub.commit('office/mailbox', { 'BOARD.md': board({ stage: 'cancelled' }) });
    expect((await start(s.office, s.runFile)).status).toBe('cancelled');
    expect(s.launches('builder')).toBe(0);
  });

  it('needs a confirmation that names the limits', async () => {
    let asked: readonly string[] = [];
    await refused(scene(), /did not confirm/, {
      confirm: async (lines) => {
        asked = lines;
        return false;
      },
    });
    expect(asked.join('\n')).toMatch(/At most 3 build and 3 review sessions/);
    expect(asked.join('\n')).toMatch(/WITHOUT A SANDBOX/);
    expect(asked).toContain('GitHub must report: Unit tests from GitHub Actions');
  });

  it('needs proven isolation', () =>
    refused(scene(), /never tried/, { obstacle: async () => 'The isolation was never tried.' }));

  it('never mixes simulated agents with a real repository', () =>
    refused(scene(), /Simulated agents cannot work/, { simulated: false }));

  it('needs two providers', async () => {
    const same = { ...fakeAgent('reviewer', ''), provider: 'simulated-builder' };
    await refused(scene({ adapters: [fakeAgent('builder', ''), same] }), /different providers/);
  });

  it('refuses while another command works', async () => {
    const s = scene();
    const unlock = await lockHome(s.office.home);
    await refused(s, /Another runner command/);
    await unlock();
  });

  it('refuses a second run until it is asked for on purpose', async () => {
    const s = await reviewed();
    await expect(start(s.office, s.runFile)).rejects.toThrow('already has the run');
    expect(s.launches('builder')).toBe(2);
    await start(s.office, s.runFile, { newRun: true });
    expect(listRuns(s.office.home).map(({ id }) => id)).toEqual([RUN, `${TASK}-run-2`]);
  });
});

describe('changes between the confirmation and the first launch', () => {
  it.each<[string, (s: Scene) => void, string]>([
    ['a hold', (s) => s.hub.commit('office/mailbox', { 'BOARD.md': board({ stage: 'blocked', blocker: BLOCKER }) }), 'paused'],
    ['another builder', (s) => s.hub.commit('office/mailbox', { 'BOARD.md': board({ owner: 'second-builder' }) }), 'blocked'],
    ['a new commit that only Git shows', (s) => {
      s.hub.move(BRANCH, s.hub.tip('main')!);
      s.hub.commit(BRANCH, { 'src/other.txt': 'x' });
      s.hub.lag.set(`refs/heads/${BRANCH}`, s.hub.tip('main')!);
    }, 'paused'],
  ])('launches nothing after %s', async (_, change, status) => {
    const s = scene();
    const confirm = async () => {
      change(s);
      return true;
    };
    expect((await start({ ...s.office, confirm }, s.runFile)).status).toBe(status);
    expect(s.launches('builder') + s.launches('reviewer')).toBe(0);
  });

  it('continues after a hold is lifted', async () => {
    const s = scene();
    const put = (change: object) => s.hub.commit('office/mailbox', { 'BOARD.md': board(change) });
    const confirm = async () => {
      put({ stage: 'blocked', blocker: BLOCKER });
      return true;
    };
    await start({ ...s.office, confirm }, s.runFile);
    put({});
    expect((await resume(s.office, RUN)).status).toBe('reviewed-locally');
  });

  it('spends no review when the task is put on hold during the build', async () => {
    const s = scene();
    const [builder, reviewer] = s.office.adapters as [AgentAdapter, AgentAdapter];
    const holding: AgentAdapter = {
      ...builder,
      command: (launch) => {
        s.hub.commit('office/mailbox', { 'BOARD.md': board({ blocker: BLOCKER }) });
        return builder.command(launch);
      },
    };
    expect((await start({ ...s.office, adapters: [holding, reviewer] }, s.runFile)).status).toBe('paused');
    expect([s.launches('builder'), s.launches('reviewer')]).toEqual([1, 0]);
  });
});

describe('the task branch', () => {
  const GOOD = { build: `fs.mkdirSync('src', { recursive: true }); fs.writeFileSync('src/work.txt', 'fixed'); answer({ summary: '', deletePaths: [] });` };
  /** A task without a PR, whose branch already has some work. */
  const withBranch = () => {
    const s = scene(GOOD);
    s.hub.move(BRANCH, s.hub.tip('main')!);
    s.hub.commit(BRANCH, { 'src/earlier.txt': 'x' });
    return s;
  };
  const rename = (s: Scene) => {
    const tip = s.hub.tip(BRANCH);
    if (tip) s.hub.move('task/new', tip);
    s.hub.commit('office/mailbox', { 'BOARD.md': board({ branch: 'task/new' }) });
  };
  const remove = (s: Scene) => s.hub.git(['update-ref', '-d', `refs/heads/${BRANCH}`]);
  const count = (s: Scene) => s.launches('builder') + s.launches('reviewer');
  const pushes = (s: Scene) => s.lines.filter((line) => line.includes('git push'));
  const during = (s: Scene, change: (s: Scene) => void): Office => ({
    ...s.office,
    confirm: async () => {
      change(s);
      return true;
    },
  });

  it.each<[string, () => Scene, (s: Scene) => void, RegExp]>([
    ['is replaced by another at the same commit', withBranch, rename, /from the branch task\/T-100 to task\/new/],
    ['gets another name before it exists', () => scene(GOOD), rename, /to task\/new/],
    ['is deleted', withBranch, remove, /task\/T-100 no longer exists/],
  ])('stops everything when it %s', async (_, make, change, reason) => {
    // Before the first launch
    const early = make();
    expect(await start(during(early, change), early.runFile)).toMatchObject({
      status: 'blocked', reason: expect.stringMatching(reason),
    });
    expect([count(early), pushes(early)]).toEqual([0, []]);

    // After the local review
    const late = make();
    expect((await start(late.office, late.runFile)).status).toBe('reviewed-locally');
    expect(pushes(late)).toHaveLength(1);
    late.lines.length = 0;
    change(late);
    expect(await verify(late.office, RUN)).toMatchObject({
      status: 'blocked', reason: expect.stringMatching(reason),
    });
    expect([count(late), pushes(late)]).toEqual([2, []]);
  });

  it.each([['is replaced', rename], ['is deleted', remove]])(
    'stops a run that is resumed after it %s',
    async (_, change) => {
      const s = withBranch();
      const hold = (put: object) => s.hub.commit('office/mailbox', { 'BOARD.md': board(put) });
      await start(during(s, () => hold({ blocker: BLOCKER })), s.runFile);
      hold({});
      change(s);
      expect((await resume(s.office, RUN)).status).toBe('blocked');
      expect(count(s)).toBe(0);
    },
  );

  it('may appear after the start, but not vanish again', async () => {
    const s = scene(GOOD);
    expect((await start(s.office, s.runFile)).status).toBe('reviewed-locally');
    s.hub.move(BRANCH, s.hub.tip('main')!);
    expect((await verify(s.office, RUN)).status).toBe('reviewed-locally');
    remove(s);
    expect((await verify(s.office, RUN)).status).toBe('blocked');
  });

  it('may get its PR later, whether it existed at the start or not', async () => {
    for (const make of [withBranch, () => scene(GOOD)]) {
      const s = make();
      await start(s.office, s.runFile);
      expect(pushes(s)[0]).toContain(`:refs/heads/${BRANCH}`);
      const sha = publish(s, 'build-1');
      expect(await verify(s.office, RUN)).toMatchObject({ status: 'ready', approvedSha: sha });
    }
  });

  it('must be the branch of the PR, and stay the one the run began with', async () => {
    const s = scene(GOOD);
    await start(s.office, s.runFile);
    const sha = publish(s, 'build-1');
    s.hub.move('task/new', sha);
    s.hub.openPr(1, 'task/new');
    expect((await verify(s.office, RUN)).status).toBe('blocked');
    s.hub.commit('office/mailbox', { 'BOARD.md': board({ stage: 'review', pr: 1, branch: 'task/new' }) });
    expect(await verify(s.office, RUN)).toMatchObject({
      status: 'blocked', reason: expect.stringContaining('to task/new'),
    });
  });

  it('may come back after it was deleted by mistake', async () => {
    const s = withBranch();
    await start(s.office, s.runFile);
    const tip = s.hub.tip(BRANCH)!;
    remove(s);
    expect((await verify(s.office, RUN)).status).toBe('blocked');
    s.hub.move(BRANCH, tip);
    expect((await verify(s.office, RUN)).status).toBe('reviewed-locally');
  });
});

it('stops when the goal on the board changes', async () => {
  const s = await reviewed();
  publish(s);
  s.hub.commit('office/mailbox', { 'BOARD.md': board({ stage: 'review', pr: 1, doneWhen: 'It also prints.' }) });
  expect(await verify(s.office, RUN)).toMatchObject({
    status: 'blocked', reason: expect.stringContaining('done'),
  });
});
