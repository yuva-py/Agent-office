import { writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { claudeCode } from '../agents/claude';
import { codex } from '../agents/codex';
import { readOnlyGitHub } from '../github/api';
import { fakeAgent } from '../sim/fakeAgent';
import { places } from '../store/home';
import { tempFolder } from '../testing/office';
import { doctorObstacle } from './doctor';
import { readRunFile, settingsDigest } from './runFile';

const file = {
  repo: 'a/b',
  task: 'T-1',
  builder: { id: 'builder', name: 'Claude', adapter: 'claude-code' },
  reviewer: { id: 'astra', name: 'Dot', adapter: 'codex' },
  allowedPaths: ['src/**'],
  checks: [{ name: 'Unit tests', command: ['npm', 'test'] }],
  requiredChecks: ['Unit tests'],
};
const read = (change: object = {}) => readRunFile(JSON.stringify({ ...file, ...change }));

describe('the run file', () => {
  it('fills in careful defaults', () => {
    expect(read()).toMatchObject({
      baseBranch: 'main', mailboxBranch: 'office/mailbox', maxFixes: 2, allowApiKeys: false,
      allowedConfig: [], minutes: { build: 30, review: 20, check: 10 },
    });
    expect(read({ minutes: { build: 5 } }).minutes).toEqual({ build: 5, review: 20, check: 10 });
  });

  it.each<[string, object, RegExp]>([
    ['an unknown setting', { maxFixs: 1 }, /unknown settings \(maxFixs\)/],
    ['an endless fix limit', { maxFixes: 50 }, /maxFixes/],
    ['a fraction as limit', { maxFixes: 1.5 }, /maxFixes/],
    ['an unknown time limit', { minutes: { biuld: 5 } }, /minutes/],
    ['no allowed path', { allowedPaths: [] }, /allowedPaths/],
    ['a path that leaves the repository', { allowedPaths: ['../x'] }, /plain path/],
    ['no check', { checks: [] }, /checks/],
    ['no required check', { requiredChecks: [] }, /requiredChecks/],
    ['a provider without an ID', { requiredChecks: [{ name: 'build' }] }, /requiredChecks/],
    ['a provider by its slug', { requiredChecks: [{ name: 'build', appId: 'some-ci' }] }, /requiredChecks/],
    ['an unknown key for a provider', { requiredChecks: [{ name: 'build', appId: 77, app: 'x' }] }, /requiredChecks/],
    ['the same rule twice', { requiredChecks: ['build', { name: 'build', appId: 15368 }] }, /requiredChecks/],
    ['a branch that is an option', { baseBranch: '--upload-pack=x' }, /baseBranch/],
    ['another repository form', { repo: 'https://x/a/b' }, /owner\/name/],
    ['a reviewer that is not on the team', { reviewer: { ...file.reviewer, id: 'dot' } }, /not the reviewer/],
    ['a reviewer as builder', { builder: { ...file.builder, id: 'astra' } }, /not a builder/],
    ['a team with two reviewers', { team: [{ id: 'astra', name: 'A', role: 'reviewer' }, { id: 'x', name: 'X', role: 'reviewer' }] }, /team/],
    ['a key as text', { allowApiKeys: 'no' }, /allowApiKeys/],
  ])('refuses %s', (_, change, reason) => {
    expect(() => read(change)).toThrow(reason);
  });

  it('accepts another provider by its ID', () => {
    const requiredChecks = ['Unit tests', { name: 'build', appId: 77 }];
    expect(read({ requiredChecks }).requiredChecks).toEqual(requiredChecks);
  });

  it('keeps the digest of a file from before providers could be named', () => {
    // Runs are bound to it. This value was made by the runner of T-019A
    expect(settingsDigest(read())).toBe('3297013dc1a203418d080e43778574390b03cc7e511f36cb377efb4618d6aedc');
  });

  it('has a digest that ignores order and notices every change', () => {
    const reordered = readRunFile(JSON.stringify(Object.fromEntries(Object.entries(file).reverse())));
    expect(settingsDigest(reordered)).toBe(settingsDigest(read()));
    expect(settingsDigest(read({ allowedPaths: ['src/*'] }))).not.toBe(settingsDigest(read()));
  });
});

describe('launch settings', () => {
  const launch = { folder: '/work', scratch: '', sessionId: 's', prompt: 'PROMPT', schema: {}, allowApiKey: false };
  const withKeys = async <T>(work: () => Promise<T>) => {
    process.env.ANTHROPIC_API_KEY = process.env.OPENAI_API_KEY = process.env.CODEX_API_KEY = 'key';
    try {
      return await work();
    } finally {
      for (const name of ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'CODEX_API_KEY']) delete process.env[name];
    }
  };

  it('gives Claude Code file tools only, and a key only when allowed', () =>
    withKeys(async () => {
      const { args, env } = await claudeCode.command(launch);
      expect(args).toContain('--restricted');
      expect(args[args.indexOf('--tools') + 1]).toBe('Read,Edit,Write,Glob,Grep');
      expect(args.join()).not.toContain('PROMPT');
      expect(env).not.toHaveProperty('ANTHROPIC_API_KEY');
      expect((await claudeCode.command({ ...launch, allowApiKey: true })).env).toHaveProperty('ANTHROPIC_API_KEY');
    }));
});

describe('agent output', () => {
  const lines = (...events: object[]) => events.map((event) => JSON.stringify(event)).join('\n');
  const result = {
    type: 'result', subtype: 'success', is_error: false, session_id: 's', structured_output: { summary: 'x' },
  };

  it('reads a complete Claude Code result', () => {
    expect(claudeCode.read(lines({ type: 'system' }, result), 's').answer).toEqual({ summary: 'x' });
  });

  it.each<[string, object[]]>([
    ['nothing', []],
    ['no result', [{ type: 'assistant' }]],
    ['something after the result', [result, { type: 'assistant' }]],
    ['an error', [{ ...result, is_error: true }]],
    ['a limit', [{ ...result, subtype: 'error_max_budget_usd' }]],
    ['another session', [{ ...result, session_id: 'other' }]],
    ['no structured answer', [{ ...result, structured_output: undefined }]],
  ])('refuses Claude Code output with %s', (_, events) => {
    expect(() => claudeCode.read(lines(...events), 's')).toThrow();
  });

  const thread = { type: 'thread.started', thread_id: 't' };
  const says = (text: string) => ({ type: 'item.completed', item: { type: 'agent_message', text } });
  const done = { type: 'turn.completed', usage: {} };

  it('reads a complete Codex result, and only its last message', () => {
    expect(codex.read(lines(thread, says('thinking'), says('{"verdict":"CHANGES"}'), done), '')).toMatchObject({
      sessionId: 't', answer: { verdict: 'CHANGES' },
    });
  });

  it.each<[string, object[]]>([
    ['no end', [thread, says('{}')]],
    ['a failed turn', [thread, says('{}'), { type: 'turn.failed', error: { message: 'limit' } }]],
    ['no thread', [says('{}'), done]],
    ['plain text', [thread, says('APPROVED'), done]],
    ['no message', [thread, done]],
  ])('refuses Codex output with %s', (_, events) => {
    expect(() => codex.read(lines(...events), '')).toThrow();
  });
});

describe('reading GitHub', () => {
  const ask = async (response: Response) => {
    const calls: [string, RequestInit][] = [];
    const read = readOnlyGitHub('token', (async (url: string, init: RequestInit) => {
      calls.push([url, init]);
      return response;
    }) as typeof fetch);
    return { answer: await read('/auth/repos/a/b/pulls/1', { method: 'POST' }), calls };
  };

  it('can only read, and only from the API', async () => {
    const { calls } = await ask(new Response('{}'));
    expect(calls[0]![0]).toBe('https://api.github.com/repos/a/b/pulls/1');
    expect(calls[0]![1]).toMatchObject({ method: 'GET', redirect: 'error' });
  });

  it('tells a used-up quota from lost access', async () => {
    const quota = new Response('{}', { status: 403, headers: { 'x-ratelimit-remaining': '0' } });
    expect((await ask(quota)).answer.status).toBe(429);
    expect((await ask(new Response('{}', { status: 403 }))).answer.status).toBe(403);
  });
});

describe('the doctor’s record', () => {
  const agent = fakeAgent('builder', '');
  const part = { version: '(no model)', program: process.execPath, passed: true, probes: [] };
  const obstacle = (record: object | null) => {
    const home = tempFolder();
    if (record) writeFileSync(places(home).doctor, JSON.stringify(record));
    return doctorObstacle(home, [agent], false);
  };

  it('opens the way only for exactly what was tried', async () => {
    expect(await obstacle({ edition: 1, parts: { [agent.id]: part } })).toBeNull();
    expect(await obstacle(null)).toContain('never tried');
    expect(await obstacle({ edition: 0, parts: {} })).toContain('another version');
    expect(await obstacle({ edition: 1, parts: {} })).toContain('did not pass');
    expect(await obstacle({ edition: 1, parts: { [agent.id]: { ...part, passed: false } } })).toContain('did not pass');
    expect(await obstacle({ edition: 1, parts: { [agent.id]: { ...part, version: '1' } } })).toContain('has changed');
  });
});
