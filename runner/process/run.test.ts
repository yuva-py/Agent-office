import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { InterruptedError } from '../core/cycle';
import { tempFolder } from '../testing/office';
import { isStillRunning, networkEnv, pickEnv, runProcess } from './run';
import type { ProcessSpec } from './run';

function run(script: string, more: Partial<ProcessSpec> = {}, folder = tempFolder()) {
  return runProcess({
    command: process.execPath,
    args: ['-e', script],
    cwd: folder,
    env: pickEnv(['PATH']),
    timeoutMs: 20_000,
    stdoutFile: join(folder, 'out'),
    stderrFile: join(folder, 'err'),
    ...more,
  });
}

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    // A zombie still answers, but does nothing any more
    return !/\) Z /.test(readFileSync(`/proc/${pid}/stat`, 'utf8'));
  } catch {
    return false;
  }
};

// Starts a helper that ignores polite requests, and tells its number
const WITH_HELPER = `
const helper = require('node:child_process').spawn(process.execPath,
  ['-e', "process.on('SIGTERM', () => {}); console.log('up'); setInterval(() => {}, 1000)"], { stdio: ['ignore', 'pipe', 'ignore'] });
helper.stdout.once('data', () => require('node:fs').writeFileSync('helper', String(helper.pid)));
process.on('SIGTERM', () => {});
setInterval(() => {}, 1000);`;

describe('runProcess', () => {
  it('passes the input and returns output and exit code', async () => {
    const result = await run(
      `process.stdin.on('data', (d) => process.stdout.write('got ' + d)).on('end', () => { console.error('hm'); process.exitCode = 4; });`,
      { input: 'this' },
    );
    expect(result).toEqual({ exitCode: 4, stdout: 'got this', stderr: 'hm\n' });
  });

  it('passes on nothing that was not listed', async () => {
    process.env.RUNNER_TEST_SECRET = 'x';
    try {
      const { stdout } = await run('console.log(Object.keys(process.env).join())', { env: networkEnv() });
      expect(stdout).not.toContain('RUNNER_TEST_SECRET');
    } finally {
      delete process.env.RUNNER_TEST_SECRET;
    }
  });

  it('reports a program that is missing or cannot start', async () => {
    await expect(run('', { command: 'no-such-program' })).rejects.toThrow('was not found');
    const folder = tempFolder();
    writeFileSync(join(folder, 'plain'), '');
    await expect(run('', { command: join(folder, 'plain') }, folder)).rejects.toThrow('EACCES');
  });

  it.each(['timeout', 'stop'])('ends every process after a %s', async (how) => {
    const folder = tempFolder();
    const stop = new AbortController();
    const helper = join(folder, 'helper');
    const ending = run(WITH_HELPER, { signal: stop.signal, timeoutMs: how === 'timeout' ? 1_500 : 20_000 }, folder);
    const caught = ending.catch((error: Error) => error);
    await expect.poll(() => existsSync(helper) && readFileSync(helper, 'utf8'), { timeout: 10_000 }).toBeTruthy();
    const pid = Number(readFileSync(helper, 'utf8'));
    expect(alive(pid)).toBe(true);
    if (how === 'stop') stop.abort();
    const error = await caught;
    expect(error).toBeInstanceOf(Error);
    expect(error instanceof InterruptedError).toBe(how === 'stop');
    await expect.poll(() => alive(pid)).toBe(false);
  }, 20_000);

  it('stops a program that floods its output', async () => {
    await expect(
      run(`setInterval(() => process.stdout.write('x'.repeat(100000)), 1)`, { maxOutputBytes: 500_000 }),
    ).rejects.toThrow('too much output');
  }, 20_000);

  it('never overwrites earlier output', async () => {
    const folder = tempFolder();
    writeFileSync(join(folder, 'out'), 'earlier');
    expect(() => run('', {}, folder)).toThrow('EEXIST');
  });

  it('tells a running process from an ended one and from a reused number', async () => {
    const folder = tempFolder();
    const processFile = join(folder, 'process.json');
    const stop = new AbortController();
    const ending = run('setInterval(() => {}, 1000)', { processFile, signal: stop.signal }, folder).catch(() => {});
    expect(isStillRunning(processFile)).toBe(true);
    const record = JSON.parse(readFileSync(processFile, 'utf8')) as { pid: number };
    writeFileSync(join(folder, 'reused.json'), JSON.stringify({ ...record, started: '1' }));
    expect(isStillRunning(join(folder, 'reused.json'))).toBe(false);
    stop.abort();
    await ending;
    expect(isStillRunning(processFile)).toBe(false);
  });
});
