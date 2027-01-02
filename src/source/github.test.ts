import { describe, expect, it, vi } from 'vitest';
import { deriveOfficeView } from '../state/view';
import base from './__fixtures__/base.json';
import failedCheck from './__fixtures__/failed-check.json';
import headKeepsMoving from './__fixtures__/head-keeps-moving.json';
import headMovesOnce from './__fixtures__/head-moves-once.json';
import missingCheck from './__fixtures__/missing-check.json';
import newPush from './__fixtures__/new-push-after-approval.json';
import rateLimit from './__fixtures__/rate-limit.json';
import skippedCheck from './__fixtures__/skipped-check.json';
import { createGitHubSource } from './github';

interface Recorded {
  status?: number;
  headers?: Record<string, string>;
  body: unknown;
  /** Holds this answer back, so another one arrives first. */
  after?: Promise<unknown>;
}
/** A list is played in order; its last entry repeats. */
type Responses = Record<string, Recorded | Recorded[]>;

const HEAD_A = '7aa31c29f8103be4d29a087c11e39a7d6f5c1004';
const BOARD_PATH = '/git/blobs/00000000000000000000000000000000000000b0';
const VERDICT_PATH = '/git/blobs/00000000000000000000000000000000000000b4';
const CONFIG = {
  owner: 'yuva-py',
  repo: 'Agent-office',
  mailboxBranch: 'office/mailbox',
  expectedChecks: ['Unit tests', 'Acceptance tests'],
};
const PREFIX = '/auth/repos/yuva-py/Agent-office';

function setup(overrides: Responses = {}) {
  let responses: Responses = { ...(base as Responses), ...overrides };
  let clock = '2026-12-29T10:42:00Z';
  const calls: { path: string; init: RequestInit }[] = [];
  const played = new Map<string, number>();

  const source = createGitHubSource(CONFIG, {
    now: () => new Date(clock),
    fetch: async (url, init) => {
      const path = String(url).replace(PREFIX, '');
      calls.push({ path, init: init! });
      const entry = responses[path];
      const n = played.get(path) ?? 0;
      played.set(path, n + 1);
      const hit = Array.isArray(entry)
        ? entry[Math.min(n, entry.length - 1)]
        : entry;
      await hit?.after;
      if (!hit) return new Response('{"message":"Not Found"}', { status: 404 });
      return new Response(
        typeof hit.body === 'string' ? hit.body : JSON.stringify(hit.body),
        { status: hit.status ?? 200, headers: hit.headers },
      );
    },
  });
  return {
    source,
    calls,
    view: async () => deriveOfficeView(await source.refresh()),
    play(next: Responses, at: string) {
      responses = { ...(base as Responses), ...next };
      played.clear();
      calls.length = 0;
      clock = at;
    },
  };
}

function editBody(path: string, from: string, to: string): Responses {
  const { body } = (base as Responses)[path] as { body: string };
  expect(body).toContain(from);
  return { [path]: { body: body.replace(from, to) } };
}

describe('GitHub source — one consistent snapshot', () => {
  it('turns an approved, passing PR into a ready item', async () => {
    const { view, calls } = setup();
    const office = await view();

    expect(office.stale).toBe(false);
    expect(office.lastVerifiedUtc).toBe('10:42 UTC');
    expect(office.readyToInspect.map((i) => i.nextAction)).toEqual([
      'PR #18 passes on 7aa31c2. Inspect on GitHub.',
    ]);
    expect(office.fixtureDescription).toContain('T-004 ready for review');
    expect(office.desksById['builder']!.task?.latestCommit?.at).toBe(
      '2026-12-29T09:58:00Z',
    );

    // Only through the Worker, without a token here, and never from the cache
    for (const { path, init } of calls) {
      expect(base).toHaveProperty([path]);
      expect(init.method ?? 'GET').toBe('GET');
      expect(new Headers(init.headers).has('authorization')).toBe(false);
      expect(init.cache).toBe('no-store');
      expect(init.credentials).toBe('same-origin');
    }
  });

  it('reads the commit author without an extra request', async () => {
    const path = `/git/commits/${HEAD_A}`;
    const { source, calls } = setup();
    expect((await source.refresh()).tasks[0]?.latestCommit?.author).toBe(
      'Mira Chen',
    );
    expect(calls.filter((c) => c.path.includes(HEAD_A)).map((c) => c.path)).toEqual([
      path,
      `/commits/${HEAD_A}/check-runs?per_page=100`,
    ]);

    const { author: _, ...anonymous } = (
      (base as Responses)[path] as { body: Record<string, unknown> }
    ).body;
    const unnamed = await setup({ [path]: { body: anonymous } }).source.refresh();
    expect(unnamed.tasks[0]?.latestCommit?.author).toBe('Unknown author');
  });

  it('makes an older approval historical after a new push', async () => {
    const office = await setup(newPush).view();

    expect(office.readyToInspect).toHaveLength(0);
    expect(office.waitingForAstra[0]?.nextAction).toBe(
      'Astra reviewed 7aa31c2. Review c08eb91.',
    );
    expect(office.desksById['builder']!.approval.status).toBe(
      'superseded-by-push',
    );
  });

  it('sends a failed check on an approved head to the builder', async () => {
    const office = await setup(failedCheck).view();

    expect(office.readyToInspect).toHaveLength(0);
    expect(office.desksById['builder']!.nextPerson).toBe('Builder');
    expect(office.desksById['builder']!.nextAction).toBe(
      'Acceptance tests failed on 7aa31c2. Open test log.',
    );
  });

  it('names a missing or skipped expected check and never calls it ready', async () => {
    const missing = await setup(missingCheck).view();
    expect(missing.readyToInspect).toHaveLength(0);
    expect(missing.desksById['builder']!.lampLabel).toBe('Unknown');
    expect(missing.desksById['builder']!.nextAction).toContain(
      'Acceptance tests is missing on 7aa31c2.',
    );

    const skipped = await setup(skippedCheck).view();
    expect(skipped.readyToInspect).toHaveLength(0);
    expect(skipped.desksById['builder']!.nextAction).toContain(
      'Acceptance tests is skipped on 7aa31c2.',
    );
  });

  it.each(['neutral', 'stale', 'something_new'])(
    'does not count a %s expected check as a pass',
    async (conclusion) => {
      const path = `/commits/${HEAD_A}/check-runs?per_page=100`;
      const { body } = (base as Responses)[path] as Recorded;
      const edited = structuredClone(body) as {
        check_runs: { conclusion: string }[];
      };
      edited.check_runs[1]!.conclusion = conclusion;
      const office = await setup({ [path]: { body: edited } }).view();
      expect(office.readyToInspect).toHaveLength(0);
      expect(office.desksById['builder']!.lampLabel).toBe('Unknown');
    },
  );

  it('says which app reported a check and which mailbox commit was read', async () => {
    const path = `/commits/${HEAD_A}/check-runs?per_page=100`;
    const body = structuredClone(((base as Responses)[path] as Recorded).body) as {
      check_runs: { app?: unknown }[];
    };
    body.check_runs[0]!.app = { slug: 'github-actions' };
    body.check_runs[1]!.app = undefined;
    const state = await setup({ [path]: { body } }).source.refresh();
    expect(state.tasks[0]!.checks.map(({ app }) => app)).toEqual(['github-actions', undefined]);
    expect(state.mailboxSha).toMatch(/^[0-9a-f]{40}$/);
  });

  it('discards the first attempt when the head moves, and never mixes two heads', async () => {
    const { source, calls } = setup(headMovesOnce);
    const state = await source.refresh();
    const task = state.tasks[0]!;

    expect(state.refresh.status).toBe('ok');
    expect(task.pr?.headSha).toMatch(/^c08eb91/);
    expect(task.latestCommit?.sha).toBe(task.pr?.headSha);
    expect(task.checks.every((c) => /\/runs\/11/.test(c.url!))).toBe(true);
    expect(calls.filter((c) => c.path === '/pulls/18')).toHaveLength(4);
    expect(deriveOfficeView(state).readyToInspect).toHaveLength(0);
  });

  it('gives up after one retry when the head keeps moving', async () => {
    const { source, view, calls } = setup(headKeepsMoving);
    const office = await view();

    expect(calls.filter((c) => c.path === '/pulls/18')).toHaveLength(4);
    expect(source.current().tasks).toHaveLength(0);
    expect(office.queueUnavailable).toBe(true);
    expect(office.staleNotice).toBe('Not verified yet. Current state unknown.');
  });

  it('retries when the mailbox itself moves', async () => {
    const path = '/git/ref/heads/office/mailbox';
    const original = (base as Responses)[path] as Recorded;
    const { source } = setup({
      [path]: [original, { body: { object: { sha: 'f'.repeat(40) } } }, original],
    });
    expect((await source.refresh()).refresh.status).toBe('ok');
  });

  it('keeps the last verified time through a rate limit, backs off, then recovers', async () => {
    const { source, view, play, calls } = setup();
    expect((await view()).readyToInspect).toHaveLength(1);

    play(rateLimit, '2026-12-29T10:50:00Z');
    const limited = await view();
    expect(limited.stale).toBe(true);
    expect(limited.readyToInspect).toHaveLength(0);
    expect(limited.queueUnavailable).toBe(true);
    expect(limited.fixtureDescription).not.toContain('handoff');
    expect(limited.desksById['boss-office'].nextAction).toBe(
      'Last verified at 10:42 UTC. Current state unknown.',
    );
    expect(limited.refreshError).toBe(
      'GitHub rate limit reached. Try again after 11:10 UTC.',
    );
    expect(source.rateLimit()).toMatchObject({ limit: 5000, remaining: 0 });

    // No requests at all until GitHub's reset time
    play({}, '2026-12-29T11:00:00Z');
    expect((await view()).stale).toBe(true);
    expect(calls).toHaveLength(0);

    play({}, '2026-12-29T11:11:00Z');
    const recovered = await view();
    expect(recovered.lastVerifiedUtc).toBe('11:11 UTC');
    expect(recovered.readyToInspect).toHaveLength(1);
  });

  it.each([
    [401, /sign-in has ended/],
    [403, /can no longer be read/],
  ])('forgets everything it read once the Worker answers %i', async (status, reason) => {
    const { source, view, play, calls } = setup();
    await view();
    const refused = { status, body: { error: 'refused' } };
    play({ '/git/ref/heads/office/mailbox': refused }, '2026-12-29T10:50:00Z');
    expect((await view()).refreshError).toMatch(reason);
    expect(source.current().tasks).toEqual([]);

    // Files and commits that were kept in memory are read again
    play({}, '2026-12-29T10:51:00Z');
    expect((await view()).readyToInspect).toHaveLength(1);
    expect(calls.map(({ path }) => path)).toContain(BOARD_PATH);
  });

  // The mailbox and the pull request are read together at the end of a refresh
  const MAILBOX_PATH = '/git/ref/heads/office/mailbox';
  const lastReads = (mailbox: Recorded, pull: Recorded): Responses => ({
    [MAILBOX_PATH]: [(base as Responses)[MAILBOX_PATH] as Recorded, mailbox],
    '/pulls/18': [(base as Responses)['/pulls/18'] as Recorded, pull],
  });
  const later = () => new Promise((resolve) => setTimeout(resolve, 20));

  it.each([
    [502, 403, /can no longer be read/],
    [502, 401, /sign-in has ended/],
    [429, 403, /can no longer be read/],
    [403, 502, /can no longer be read/],
  ])(
    'forgets everything when parallel reads answer %i and then %i',
    async (first, second, reason) => {
      const { source, view, play, calls } = setup();
      await view();
      const early = { status: first, body: {} };
      const late = { status: second, body: {}, after: later() };
      play(lastReads(late, early), '2026-12-29T10:50:00Z');
      expect((await view()).refreshError).toMatch(reason);
      expect(source.current().tasks).toEqual([]);

      play({}, '2026-12-29T11:50:00Z');
      expect((await view()).readyToInspect).toHaveLength(1);
      expect(calls.map(({ path }) => path)).toContain(BOARD_PATH);
    },
  );

  it('keeps cached files after a failure that is not about access', async () => {
    const { source, view, play, calls } = setup();
    await view();
    const failed = { status: 502, body: {} };
    play(lastReads({ ...failed, after: later() }, failed), '2026-12-29T10:50:00Z');
    expect((await view()).refreshError).toMatch(/complete answer/);
    expect(source.current().tasks).toHaveLength(1);
    play({}, '2026-12-29T10:51:00Z');
    await view();
    expect(calls.map(({ path }) => path)).not.toContain(BOARD_PATH);
  });

  it('counts a denial whose body never arrives', async () => {
    const answers = [Response.json({}, { status: 502 })];
    const broken = new ReadableStream({ start: (c) => c.error(new Error('cut')) });
    const source = createGitHubSource(CONFIG, {
      fetch: async () => answers.pop() ?? new Response(broken, { status: 403 }),
    });
    await source.refresh();
    expect((await source.refresh()).refresh.error).toMatch(/can no longer be read/);
  });

  it('treats a partial refresh as unverified', async () => {
    const office = await setup({
      [`/commits/${HEAD_A}/check-runs?per_page=100`]: {
        status: 502,
        body: 'Bad gateway',
      },
    }).view();
    expect(office.stale).toBe(true);
    expect(office.readyToInspect).toHaveLength(0);
  });

  it('runs one refresh at a time', async () => {
    const { source, calls } = setup();
    await Promise.all([source.refresh(), source.refresh()]);
    expect(calls.filter((c) => c.path === '/pulls/18')).toHaveLength(2);
  });
});

describe('GitHub source — mailbox records', () => {
  it('says which branch is missing when there is no mailbox', async () => {
    const office = await setup({
      '/git/ref/heads/office/mailbox': { status: 404, body: {} },
    }).view();
    expect(office.refreshError).toBe(
      'Branch office/mailbox was not found in yuva-py/Agent-office.',
    );
  });

  it.each([
    ['a missing field', BOARD_PATH, '"doneWhen"', '"done"', 'doneWhen'],
    ['a clashing branch', BOARD_PATH, 'T-004-last-commit', 'T-009', 'PR #18 comes from'],
    ['a shortened approval SHA', VERDICT_PATH, HEAD_A, '7aa31c2', 'full head SHA'],
    ['a misnumbered verdict', VERDICT_PATH, '"sequence": 2', '"sequence": 7', 'clashes'],
  ])('flags %s and keeps it out of the queue', async (_, path, from, to, reason) => {
    const office = await setup(editBody(path, from, to)).view();
    expect(office.stale).toBe(false);
    expect(office.flaggedTasks[0]?.reason).toContain(reason);
    expect(office.readyToInspect).toHaveLength(0);
  });

  it('reads the branch head when no PR is open, and says so when there are no commits', async () => {
    const noPr = editBody(BOARD_PATH, '"pr": 18', '"pr": null');
    const branch = '/git/ref/heads/task/T-004-last-commit';
    const pushed = setup({
      ...noPr,
      [branch]: { body: { object: { sha: HEAD_A } } },
    });
    expect((await pushed.source.refresh()).tasks[0]?.latestCommit?.sha).toBe(
      HEAD_A,
    );

    const { body } = noPr[BOARD_PATH] as { body: string };
    const empty = await setup({
      [BOARD_PATH]: { body: body.replace('"review"', '"building"') },
    }).view();
    expect(empty.desksById['builder']!.nextAction).toContain('No commits yet');
  });
});

describe('GitHub source — a cancelled refresh', () => {
  const REF = '/git/ref/heads/office/mailbox';
  const gate = () => {
    let open = () => {};
    return { after: new Promise<void>((done) => (open = done)), open: () => open() };
  };

  it('aborts its open request and starts no other', async () => {
    const { after, open } = gate();
    const { source, calls } = setup({ [REF]: { ...(base as Responses)[REF] as Recorded, after } });
    const before = source.current();
    const answer = source.refresh();
    expect(calls[0]!.init.signal!.aborted).toBe(false);
    source.cancel();
    expect(calls[0]!.init.signal!.aborted).toBe(true);
    open();
    expect(await answer).toBe(before);
    expect(calls).toHaveLength(1);
  });

  it.each([401, 403, 429])('ignores a late %s and keeps the last snapshot', async (status) => {
    const { source, calls, play } = setup();
    const verified = await source.refresh();
    const { after, open } = gate();
    play({ [REF]: { status, body: {}, after } }, '2026-12-29T10:50:00Z');
    const answer = source.refresh();
    source.cancel();
    open();
    await answer;
    expect(source.current()).toBe(verified);

    // Not blocked by the late answer either
    play({}, '2026-12-29T10:51:00Z');
    expect((await source.refresh()).refresh.status).toBe('ok');
    expect(calls.length).toBeGreaterThan(1);
  });

  it('never overwrites the refresh that follows it', async () => {
    const { after, open } = gate();
    const { source, play } = setup({ '/pulls/18': { ...(base as Responses)['/pulls/18'] as Recorded, after } });
    const old = source.refresh();
    source.cancel();
    play(newPush as Responses, '2026-12-29T10:50:00Z');
    const fresh = source.refresh();
    expect(fresh).not.toBe(old);
    const shown = await fresh;
    open();
    await old;
    expect(source.current()).toBe(shown);
    expect(source.refresh()).not.toBe(fresh);
  });

  it('does not show an empty office as verified when access was lost first', async () => {
    const { source, play } = setup();
    await source.refresh();
    const { after, open } = gate();
    const [ref, pull] = [REF, '/pulls/18'].map((path) => (base as Responses)[path] as Recorded);
    // The closing look: access is lost while the mailbox still has to answer
    play(
      { [REF]: [ref!, { ...ref!, after }], '/pulls/18': [pull!, { status: 403, body: {} }] },
      '2026-12-29T10:50:00Z',
    );
    const answer = source.refresh();
    await vi.waitFor(() => expect(source.current().tasks).toEqual([]));
    source.cancel();
    open();
    await answer;
    expect(source.current()).toMatchObject({ tasks: [], refresh: { status: 'failed' } });
  });
});
