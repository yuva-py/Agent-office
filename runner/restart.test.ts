import { appendFileSync, copyFileSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { bubblewrap, unsandboxed } from './checks/sandbox';
import { resume, start, verify } from './commands';
import type { Office } from './commands';
import { places } from './store/home';
import { cutLog, isAgent, reviewed, RUN, scene } from './testing/office';
import type { Scene } from './testing/office';

/** A step leaves files only after its start was logged, so a crash cannot leave these. */
function forgetLaterSteps(s: Scene): void {
  const evidence = join(places(s.office.home).run(RUN), 'evidence');
  const started = s.events().flatMap((event) => (event.type === 'step-started' ? [event.step.op] : []));
  for (const op of readdirSync(evidence).filter((name) => !started.includes(name))) {
    rmSync(join(evidence, op), { recursive: true });
  }
}

describe('a run that was cut off', () => {
  it('starts nothing over the files of a step that its log does not know', async () => {
    const s = await reviewed();
    cutLog(s, RUN, 3);
    const before = s.launches('builder');
    expect(await resume(s.office, RUN)).toMatchObject({
      status: 'blocked', reason: expect.stringContaining('earlier attempt'),
    });
    expect(s.launches('builder')).toBe(before);
  });

  it('ends the same way from every point in its log', async () => {
    const complete = await reviewed();
    const crashAfter = async (keep: number) => {
      const s = scene({ copyOf: complete });
      const last = cutLog(s, RUN, keep);
      forgetLaterSteps(s);
      const launches = () => s.launches('builder') + s.launches('reviewer');
      const before = launches();
      const at = `cut after ${keep}`;
      const done = s.events().some((event) => event.type === 'step-finished' && event.op === 'review-2');
      if (done) {
        expect((await verify(s.office, RUN)).status, at).toBe('reviewed-locally');
        expect(launches(), at).toBe(before);
        return;
      }
      let outcome = await resume(s.office, RUN);
      if (last?.type === 'step-started' && isAgent(last.step)) {
        // It was launched, but its folder is gone, so only Yuvaraj can repeat it
        expect(launches(), at).toBe(before);
        expect(outcome, at).toMatchObject({ status: 'paused' });
        outcome = await resume(s.office, RUN, { repeatStep: true });
      }
      expect(outcome, at).toMatchObject({ status: 'reviewed-locally' });
    };
    await Promise.all(Array.from({ length: complete.events().length - 1 }, (_, i) => crashAfter(i + 1)));
  }, 60_000);

  it('uses the answer of an agent that finished just before the crash', async () => {
    // The folder of a step stays until the next step starts
    const s = scene();
    let calls = 0;
    const office: Office = { ...s.office, now: () => new Date(Date.UTC(2027, 0, 1, 0, 0, calls++)) };
    const crashing: Office = {
      ...office,
      now: () => {
        // started, observe (2), build started, and then the build's result is lost
        if (calls === 4) throw new Error('power cut');
        return office.now!();
      },
    };
    await expect(start(crashing, s.runFile)).rejects.toThrow('power cut');
    expect(s.launches('builder')).toBe(1);
    calls = 10;
    expect((await resume(office, RUN)).status).toBe('reviewed-locally');
    expect(s.launches('builder')).toBe(2);
    expect(s.steps()).not.toContain('build-3');
  });

  it('waits for an agent that outlived the runner', async () => {
    const s = await reviewed();
    cutLog(s, RUN, 4);
    const file = join(places(s.office.home).run(RUN), 'evidence/build-1/process.json');
    const stat = readFileSync(`/proc/${process.pid}/stat`, 'utf8');
    const started = stat.slice(stat.lastIndexOf(')') + 2).split(' ')[19];
    writeFileSync(file, JSON.stringify({ pid: process.pid, started }));
    const before = s.launches('builder');
    for (let i = 0; i < 2; i++) {
      expect(await resume(s.office, RUN)).toMatchObject({
        status: 'paused', reason: expect.stringContaining('still running'),
      });
    }
    await expect(resume(s.office, RUN, { repeatStep: true })).rejects.toThrow('none to repeat');
    expect(s.launches('builder')).toBe(before);
  });

  it('pauses when Yuvaraj stops it, and repeats only on request', async () => {
    const s = scene({
      build: `if (launches === 1) { setInterval(() => {}, 1000); return; }
        fs.mkdirSync('src', { recursive: true }); fs.writeFileSync('src/work.txt', 'fixed');
        answer({ summary: '', deletePaths: [] });`,
    });
    const stop = new AbortController();
    const waiting = start({ ...s.office, signal: stop.signal }, s.runFile);
    await expect.poll(() => s.launches('builder'), { timeout: 10_000 }).toBe(1);
    stop.abort();
    expect(await waiting).toMatchObject({ status: 'paused', reason: expect.stringContaining('interrupted') });
    await expect(resume(s.office, RUN)).rejects.toThrow('--repeat-step');
    expect(s.launches('builder')).toBe(1);
    expect((await resume(s.office, RUN, { repeatStep: true })).status).toBe('reviewed-locally');
    expect(s.launches('builder')).toBe(2);
  }, 20_000);

  it('refuses changed settings', async () => {
    const s = await reviewed();
    s.settings({ maxFixes: 1 });
    await expect(verify(s.office, RUN)).rejects.toThrow('has changed since the run started');
    s.settings({});
    expect((await verify(s.office, RUN)).status).toBe('reviewed-locally');
  });

  it('refuses a damaged log and ignores a cut-off last line', async () => {
    const s = await reviewed();
    const path = places(s.office.home).journal(RUN);
    copyFileSync(path, `${path}.copy`);
    appendFileSync(path, '{"v":1,"seq":');
    expect((await verify(s.office, RUN)).status).toBe('reviewed-locally');
    writeFileSync(path, readFileSync(`${path}.copy`, 'utf8').replace('"seq":3', '"seq":4'));
    await expect(verify(s.office, RUN)).rejects.toThrow('out of order');
  });

  it('keeps sandboxed checks for a run that began with them', async () => {
    const s = await reviewed();
    const path = places(s.office.home).journal(RUN);
    writeFileSync(path, readFileSync(path, 'utf8').replace('"isolated":false', '"isolated":true'));
    await expect(verify({ ...s.office, executor: unsandboxed }, RUN)).rejects.toThrow('keeps them');
    expect((await verify({ ...s.office, executor: bubblewrap }, RUN)).status).toBe('reviewed-locally');
  });
});
