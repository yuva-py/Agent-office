import { appendFileSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Launch } from './agents/types';
import { resume, start } from './commands';
import type { RunEvent } from './core/types';
import { listRuns, places } from './store/home';
import { BLOCKER, board, BRANCH, cutLog, plan, RUN, scene, TASK } from './testing/office';
import type { Scene } from './testing/office';

/** The log as it was right before the event, with every file still in place. */
const cutBefore = (s: Scene, find: (event: RunEvent) => boolean) =>
  cutLog(s, RUN, s.events().findIndex(find));
const launches = (s: Scene) => s.launches('builder') + s.launches('reviewer');
const evidence = (s: Scene, op: string) => join(places(s.office.home).run(RUN), 'evidence', op);

/** A clock that fails when the runner wants to log the end of a step. */
const crashIn = (s: Scene, op: string) => () => {
  const last = listRuns(s.office.home)[0]?.events?.at(-1);
  if (last?.type === 'step-started' && last.step.op === op) throw new Error('power cut');
  return new Date();
};

const GOOD_BUILD = `fs.mkdirSync('src', { recursive: true }); fs.writeFileSync('src/work.txt', 'fixed');
  answer({ summary: '', deletePaths: [] });`;
const GOOD_REVIEW = `answer({ headSha: JSON.parse(fs.readFileSync('context/task.json')).headSha, verdict: 'APPROVED', findings: [], notes: '' });`;

describe('the answer of an agent after a crash', () => {
  it.each([
    ['builder', 'build-1', { build: `${GOOD_BUILD} process.exitCode = 1;` }],
    ['reviewer', 'review-1', { build: GOOD_BUILD, review: `${GOOD_REVIEW} process.exitCode = 1;` }],
  ])('is not used when the %s failed', async (_, op, scripts) => {
    const s = scene(scripts);
    expect((await start(s.office, s.runFile)).status).toBe('blocked');
    cutBefore(s, (event) => event.type === 'step-failed' && event.op === op);
    const before = launches(s);
    expect(await resume(s.office, RUN)).toMatchObject({
      status: 'paused', reason: expect.stringContaining(`${op} was interrupted`),
    });
    expect(launches(s)).toBe(before);
  });

  it.each(['build-1', 'review-1'])('is used when %s is known to have succeeded', async (op) => {
    const s = scene({ build: GOOD_BUILD, review: GOOD_REVIEW });
    await expect(start({ ...s.office, now: crashIn(s, op) }, s.runFile)).rejects.toThrow('power cut');
    const before = launches(s);
    expect((await resume(s.office, RUN)).status).toBe('reviewed-locally');
    expect(launches(s)).toBe(op === 'build-1' ? before + 1 : before);
  });

  it.each<[string, (folder: string) => void]>([
    ['there is no proof', (folder) => rmSync(join(folder, 'completed.json'))],
    ['the proof is cut off', (folder) => writeFileSync(join(folder, 'completed.json'), '{"ru')],
    ['the proof is from another step', (folder) => {
      const file = join(folder, 'completed.json');
      writeFileSync(file, readFileSync(file, 'utf8').replaceAll('review-1', 'review-2'));
    }],
    ['the output has changed since', (folder) => appendFileSync(join(folder, 'stdout.jsonl'), '\n')],
    ['the output is gone', (folder) => rmSync(join(folder, 'stdout.jsonl'))],
  ])('is not used when %s', async (_, damage) => {
    const s = scene({ build: GOOD_BUILD, review: GOOD_REVIEW });
    await expect(start({ ...s.office, now: crashIn(s, 'review-1') }, s.runFile)).rejects.toThrow('power cut');
    damage(evidence(s, 'review-1'));
    const before = launches(s);
    expect((await resume(s.office, RUN)).status).toBe('paused');
    expect(launches(s)).toBe(before);
  });
});

describe('a launch that the evidence does not rule out', () => {
  const FILES = ['launch.json', 'process.json', 'stdout.jsonl', 'stderr.txt', 'completed.json'];
  const only = (kept: string) => (folder: string) =>
    FILES.filter((name) => name !== kept).forEach((name) => rmSync(join(folder, name), { force: true }));

  async function crashed(op: string): Promise<Scene> {
    const s = scene({ build: GOOD_BUILD, review: GOOD_REVIEW });
    await expect(start({ ...s.office, now: crashIn(s, op) }, s.runFile)).rejects.toThrow('power cut');
    return s;
  }

  describe.each(['build-1', 'review-1'])('%s', (op) => {
    it.each<[string, (folder: string) => void]>([
      ['only launch.json is gone', (folder) => rmSync(join(folder, 'launch.json'))],
      ...FILES.map((name): [string, (folder: string) => void] => [`only ${name} is left`, only(name)]),
      ['only the workspace is left', (folder) => rmSync(folder, { recursive: true })],
      ['process.json is unreadable and there is no proof', (folder) => {
        rmSync(join(folder, 'completed.json'));
        writeFileSync(join(folder, 'process.json'), '{');
      }],
    ])('is repeated only on request when %s', async (_, damage) => {
      const s = await crashed(op);
      damage(evidence(s, op));
      const before = launches(s);
      expect(await resume(s.office, RUN)).toMatchObject({
        status: 'paused', reason: expect.stringContaining(`${op} was interrupted`),
      });
      await expect(resume(s.office, RUN)).rejects.toThrow('--repeat-step');
      expect(launches(s)).toBe(before);
      expect((await resume(s.office, RUN, { repeatStep: true })).status).toBe('reviewed-locally');
      expect(launches(s)).toBe(op === 'build-1' ? before + 2 : before + 1);
    });

    it('is waited for while it still runs, even without launch.json', async () => {
      const s = await crashed(op);
      rmSync(join(evidence(s, op), 'launch.json'));
      const stat = readFileSync(`/proc/${process.pid}/stat`, 'utf8');
      const started = stat.slice(stat.lastIndexOf(')') + 2).split(' ')[19];
      writeFileSync(join(evidence(s, op), 'process.json'), JSON.stringify({ pid: process.pid, started }));
      const before = launches(s);
      expect(await resume(s.office, RUN)).toMatchObject({
        status: 'paused', reason: expect.stringContaining('still running'),
      });
      expect(launches(s)).toBe(before);
    });
  });

  it('remembers a build by its commit when all files are gone', async () => {
    const s = await crashed('build-1');
    rmSync(join(places(s.office.home).run(RUN), 'evidence'), { recursive: true });
    rmSync(join(places(s.office.home).run(RUN), 'work'), { recursive: true });
    expect((await resume(s.office, RUN)).status).toBe('paused');
    expect(launches(s)).toBe(1);
  });
});

describe('a step that was logged but never launched', () => {
  /** Stopped between the log and the launch of a step, while its folders were prepared. */
  async function unlaunched(op: string): Promise<Scene> {
    const s = scene();
    const now = crashIn(s, op);
    const adapters = s.office.adapters.map((adapter) => ({
      ...adapter,
      command: async (launch: Launch) => {
        const command = await adapter.command(launch);
        now();
        return command;
      },
    }));
    await expect(start({ ...s.office, adapters, now }, s.runFile)).rejects.toThrow('power cut');
    expect(launches(s)).toBe(op === 'build-1' ? 0 : 1);
    return s;
  }
  const toBoard = (s: Scene, change: object) =>
    s.hub.commit('office/mailbox', { 'BOARD.md': board(change) });

  describe.each(['build-1', 'review-1'])('%s', (op) => {
    it.each<[string, (s: Scene) => void, string]>([
      ['was cancelled', (s) => toBoard(s, { stage: 'cancelled' }), 'cancelled'],
      ['was merged', (s) => {
        s.hub.move(BRANCH, s.hub.tip('main')!);
        s.hub.openPr(1, BRANCH, { open: false, merged: true });
        toBoard(s, { pr: 1 });
      }, 'merged'],
      ['is on hold', (s) => toBoard(s, { stage: 'blocked', blocker: BLOCKER }), 'paused'],
      ['went to another builder', (s) => toBoard(s, { owner: 'second-builder' }), 'blocked'],
      ['has another plan text', (s) => s.hub.commit('office/mailbox', { [`plans/${TASK}.md`]: plan('Other.') }), 'blocked'],
      ['has a newer main', (s) => s.hub.commit('main', { 'README.md': 'newer' }), 'blocked'],
      ['has a foreign commit', (s) => {
        s.hub.move(BRANCH, s.hub.tip('main')!);
        s.hub.commit(BRANCH, { 'src/other.txt': 'x' });
      }, 'blocked'],
    ])('is not launched when the task %s', async (_, change, status) => {
      const s = await unlaunched(op);
      change(s);
      const before = launches(s);
      expect((await resume(s.office, RUN)).status).toBe(status);
      expect(launches(s)).toBe(before);
    });

    it.each(['while its folders were prepared', 'before anything was prepared'])(
      'is launched when nothing has changed and it stopped %s',
      async (when) => {
        const s = await unlaunched(op);
        if (when.startsWith('before')) {
          rmSync(evidence(s, op), { recursive: true });
          rmSync(join(places(s.office.home).run(RUN), 'work', op), { recursive: true });
        }
        expect((await resume(s.office, RUN)).status).toBe('reviewed-locally');
        expect([s.launches('builder'), s.launches('reviewer')]).toEqual([2, 2]);
      },
    );
  });
});
