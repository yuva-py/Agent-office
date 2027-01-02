import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PrivateRepository } from '../git/repository';
import { probeSandbox } from '../setup/doctor';
import { runDemo } from '../sim/demo';
import { FakeHub } from '../sim/hub';
import { tempFolder } from '../testing/office';
import { prepareDependencies, runChecks } from './checks';
import { bubblewrap, bubblewrapVersion, unsandboxed } from './sandbox';

// A missing sandbox may be skipped on a laptop, never in CI
const required = Boolean(process.env.CI || process.env.REQUIRE_SANDBOX);

describe.skipIf(!required && !bubblewrapVersion())('bubblewrap', () => {
  it('holds every escape attempt', async () => {
    const probes = await probeSandbox(tempFolder(), bubblewrap);
    expect(probes.filter(({ ok }) => !ok)).toEqual([]);
    expect(probes.length).toBeGreaterThan(10);
  }, 20_000);

  it('shows the whole cycle with fake agents', async () => {
    const lines: string[] = [];
    const outcomes = await runDemo(bubblewrap, (line) => lines.push(line));
    expect(outcomes.map(({ status }) => status)).toEqual([
      'reviewed-locally', 'paused', 'ready', 'blocked',
    ]);
    expect(lines.every((line) => line.startsWith('SIMULATED'))).toBe(true);
  }, 30_000);
});

it('the same attempts get through without a sandbox, so the probes can tell', async () => {
  const failed = (await probeSandbox(tempFolder(), unsandboxed)).filter(({ ok }) => !ok);
  expect(failed.map(({ name }) => name)).toEqual(
    expect.arrayContaining([
      'another folder cannot be read',
      'services on this computer cannot be reached',
      'a timeout ends every process',
    ]),
  );
}, 20_000);

describe('checks', () => {
  async function setup(files: Record<string, string>) {
    const folder = tempFolder();
    const hub = new FakeHub(folder);
    const sha = hub.commit('main', files);
    const repo = await PrivateRepository.open(join(folder, 'private.git'), hub.path);
    await repo.fetch(['main']);
    return { folder, sha, context: { repo, executor: unsandboxed, timeoutMs: 20_000 } };
  }

  it('gives every check its own copy and reports each failure', async () => {
    const { folder, sha, context } = await setup({ 'a.txt': 'a' });
    const node = (script: string) => ['node', '-e', script];
    const result = await runChecks(
      sha,
      [
        { name: 'One', command: node("fs.rmSync('a.txt')") },
        { name: 'Two', command: node("fs.readFileSync('a.txt')") },
        { name: 'Three', command: node("console.log('\\u001b[31mreason\\u001b[0m'); process.exit(2)") },
      ],
      null, join(folder, 'work'), context,
    );
    expect(result).toMatchObject({ state: 'fail', ran: [{ passed: true }, { passed: true }, { passed: false }] });
    expect(result.findings).toEqual(['Check "Three" failed with exit code 2:\nreason']);
  });

  it('treats a check that never ends as failed', async () => {
    const { folder, sha, context } = await setup({ a: '' });
    const command = ['node', '-e', 'setInterval(() => {}, 1000)'];
    const result = await runChecks(sha, [{ name: 'Slow', command }], null, join(folder, 'work'), { ...context, timeoutMs: 500 });
    expect(result.findings[0]).toContain('took longer');
  });

  it('installs dependencies once per set of input files', async () => {
    const { folder, sha, context } = await setup({ lock: '1' });
    const cache = join(folder, 'cache');
    const script = `fs.mkdirSync('node_modules/pkg', { recursive: true }); fs.appendFileSync(${JSON.stringify(join(folder, 'installs'))}, 'x')`;
    const rules = { install: [process.execPath, '-e', script], inputs: ['lock'] };
    const first = await prepareDependencies(sha, rules, cache, context);
    expect(await prepareDependencies(sha, rules, cache, context)).toBe(first);
    expect(readdirSync(first!)).toEqual(['pkg']);
    expect(readdirSync(cache)).toHaveLength(1);
    const broken = { ...rules, install: [process.execPath, '-e', 'process.exit(1)'] };
    await expect(prepareDependencies(sha, broken, cache, context)).rejects.toThrow('installing');
    expect(existsSync(first!)).toBe(true);
  });
});
