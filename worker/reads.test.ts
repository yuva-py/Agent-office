import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { readForOffice } from './reads';
import { MAX_GITHUB_REQUESTS } from './repositories';
import { sealSession } from './session';

const SECRET = 'dummy-client-secret';
const TOKEN = 'dummy-user-token';
const SHA = 'a'.repeat(40);
const REPO = 'mira/office';
const MAILBOX = '/git/ref/heads/office/mailbox';

let cookie: string;
beforeAll(async () => {
  const session = { login: 'mira', token: TOKEN, expiresAt: Date.now() + 60_000 };
  cookie = `session=${await sealSession(session, SECRET)}`;
});
afterEach(() => vi.unstubAllGlobals());

const installation = (id: number, login: string) => ({
  id,
  account: { login },
  html_url: `https://github.com/settings/installations/${id}`,
});

const list = (field: string, rows: unknown[], total = rows.length, headers = {}) =>
  Response.json({ total_count: total, [field]: rows }, { headers });

const allowed: Record<string, () => Response> = {
  '/user/installations': () =>
    list('installations', [installation(1, 'mira'), installation(2, 'studio')]),
  '/user/installations/1/repositories': () =>
    list('repositories', [{ full_name: REPO }]),
};

async function read(
  path: string,
  answers: Record<string, (page: number) => Response> = {},
  repo = REPO,
) {
  const calls: { path: string; init: RequestInit }[] = [];
  vi.stubGlobal('fetch', async (address: string, init: RequestInit) => {
    const url = new URL(address);
    calls.push({ path: url.pathname + url.search, init });
    const reply = { ...allowed, ...answers }[url.pathname];
    return reply?.(Number(url.searchParams.get('page'))) ?? Response.json({});
  });
  const response = await readForOffice(
    new Request(`https://office.example/auth/repos/${repo}${path}`, {
      headers: { Cookie: cookie },
    }),
    SECRET,
  );
  return { response, calls };
}

describe('readForOffice', () => {
  it.each([
    MAILBOX,
    '/git/ref/heads/fix%23one',
    `/git/trees/${SHA}?recursive=1`,
    `/git/blobs/${SHA}`,
    `/git/commits/${SHA}`,
    `/commits/${SHA}/check-runs?per_page=100`,
    '/pulls/18',
  ])('checks access with two requests, then reads %s', async (path) => {
    const { response, calls } = await read(path);
    expect(response.status).toBe(200);
    expect(calls.map((call) => call.path)).toEqual([
      '/user/installations?per_page=100&page=1',
      '/user/installations/1/repositories?per_page=100&page=1',
      `/repos/${REPO}${path}`,
    ]);
    for (const { init } of calls) expect(init.redirect).toBe('manual');
  });

  it.each([
    `${MAILBOX}?ref=main`,
    '/git/ref/heads/',
    '/git/ref/heads/a//b',
    '/git/ref/heads/..%2F..%2Fissues',
    '/git/ref/heads/a%5C..%5Cb',
    '/git/ref/heads/a%00',
    '/git/ref/heads/%zz',
    '/git/ref/heads/../../../issues',
    '/git/ref/heads/%2e%2e/%2e%2e/%2e%2e/issues',
    '/git/ref/tags/v1',
    `/git/trees/${SHA}`,
    `/git/trees/${SHA}?recursive=1&per_page=5`,
    '/git/trees/main?recursive=1',
    `/git/blobs/${SHA.slice(1)}`,
    `/git/blobs/${SHA}/`,
    `/git/commits/${SHA}?x=1`,
    `/commits/${SHA}/check-runs`,
    `/commits/${SHA}/check-runs?per_page=100&page=2`,
    '/pulls/0',
    '/pulls/18/files',
    '/pulls',
    '',
  ])('refuses "%s" before it contacts GitHub', async (path) => {
    const { response, calls } = await read(path);
    expect(response.status).toBe(404);
    expect(calls).toEqual([]);
  });

  it.each(['mira/%2e%2e', '%2e/office', 'mi.ra/office', 'mira/of%66ice'])(
    'refuses the disguised repository %s before it contacts GitHub',
    async (repo) => {
      const { response, calls } = await read('/pulls/18', {}, repo);
      expect(response.status).toBe(404);
      expect(calls).toEqual([]);
    },
  );

  it('sends a file as plain text, whatever GitHub calls it', async () => {
    const page = '<script>alert(1)</script>';
    const { response, calls } = await read(`/git/blobs/${SHA}`, {
      [`/repos/${REPO}/git/blobs/${SHA}`]: () =>
        new Response(page, {
          headers: { 'Content-Type': 'text/html', 'Set-Cookie': 'session=x' },
        }),
    });
    expect(await response.text()).toBe(page);
    expect(response.headers.get('content-type')).toMatch(/^text\/plain/);
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(new Headers(calls.at(-1)!.init.headers).get('accept')).toContain('raw');
  });

  const quota = {
    'x-ratelimit-limit': '5000',
    'x-ratelimit-remaining': '0',
    'x-ratelimit-reset': '1893456000',
  };
  it.each([
    ['the installation list', '/user/installations'],
    ['the repository list', '/user/installations/1/repositories'],
    ['the read', `/repos/${REPO}${MAILBOX}`],
  ])('answers 429 with the quota when %s hits a 403 rate limit', async (_name, path) => {
    const { response, calls } = await read(MAILBOX, {
      [path]: () => Response.json({ message: TOKEN }, { status: 403, headers: quota }),
    });
    expect(response.status).toBe(429);
    expect(Object.fromEntries(response.headers)).toMatchObject(quota);
    expect(await response.json()).toEqual({ error: 'limited' });
    expect(calls.at(-1)!.path).toMatch(path);
  });

  it.each([
    ['a redirect', () => new Response(null, { status: 301, headers: { Location: 'https://evil.example' } })],
    ['no answer', () => { throw new TypeError('network'); }],
  ])('answers 502 after %s', async (_name, reply) => {
    const { response } = await read(MAILBOX, { [`/repos/${REPO}${MAILBOX}`]: reply });
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ error: 'failed' });
  });

  it.each([
    [MAX_GITHUB_REQUESTS - 2, 200, MAX_GITHUB_REQUESTS],
    [MAX_GITHUB_REQUESTS - 1, 502, MAX_GITHUB_REQUESTS - 1],
  ])('with %i pages of repositories answers %i after %i requests', async (pages, status, sent) => {
    const next = { Link: '<https://api.github.com/x?page=2>; rel="next"' };
    const { response, calls } = await read(MAILBOX, {
      '/user/installations/1/repositories': (page) =>
        list(
          'repositories',
          [{ full_name: page === 1 ? REPO : `mira/r${page}` }],
          pages,
          page < pages ? next : {},
        ),
    });
    expect(response.status).toBe(status);
    expect(calls).toHaveLength(sent);
  });
});
