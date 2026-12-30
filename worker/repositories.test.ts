import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { listRepositories, MAX_GITHUB_REQUESTS } from './repositories';
import { sealSession } from './session';

const SECRET = 'dummy-client-secret';
const TOKEN = 'dummy-user-token';
const INSTALLATIONS = '/user/installations';

let cookie: string;
beforeAll(async () => {
  const session = { login: 'mira', token: TOKEN, expiresAt: Date.now() + 60_000 };
  cookie = `session=${await sealSession(session, SECRET)}`;
});
afterEach(() => vi.unstubAllGlobals());

const installation = (id: number, extra: object = {}) => ({
  id,
  account: { login: `account-${id}` },
  html_url: `https://github.com/settings/installations/${id}`,
  suspended_at: null,
  ...extra,
});

/** One page of a GitHub list. The total covers every page. */
const installationPage = (rows: unknown[], total = rows.length) =>
  Response.json({ total_count: total, installations: rows });

const repositoryPage = (names: unknown[], total = names.length, headers = {}) =>
  Response.json(
    {
      total_count: total,
      repositories: names.map((full_name) => ({ full_name })),
    },
    { headers },
  );

/** Answers every GitHub request, and reports what the page gets to see. */
async function list(github: (path: string, page: number) => Response) {
  const calls: { path: string; url: string; init: RequestInit }[] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const { pathname, searchParams } = new URL(url);
    calls.push({ path: pathname, url, init });
    return github(pathname, Number(searchParams.get('page')));
  });
  const request = new Request('https://office.example/auth/repositories', {
    headers: { Cookie: cookie },
  });
  const response = await listRepositories(request, SECRET);
  return { status: response.status, body: await response.json(), calls };
}

const next = { Link: '<https://evil.example/steal?page=2>; rel="next"' };

describe('listRepositories', () => {
  it('reads the next page without following the address GitHub names', async () => {
    const { status, body, calls } = await list((path, page) =>
      path === INSTALLATIONS
        ? installationPage([installation(1)])
        : repositoryPage([`mira/page-${page}`], 2, page === 1 ? next : {}),
    );
    expect(status).toBe(200);
    expect(body).toMatchObject({
      installations: [{ repositories: ['mira/page-1', 'mira/page-2'] }],
    });
    expect(calls).toHaveLength(3);
    for (const { url, init } of calls) {
      expect(url).toMatch(/^https:\/\/api\.github\.com\/.*per_page=100/);
      expect(init.redirect).toBe('manual');
    }
  });

  it('lists a suspended installation without reading it, beside a usable one', async () => {
    const { status, body, calls } = await list((path) => {
      if (path === INSTALLATIONS) {
        const suspended_at = '2026-12-01T00:00:00Z';
        return installationPage([
          installation(1, { suspended_at }),
          installation(2),
        ]);
      }
      return path.includes('/1/')
        ? Response.json({ message: 'suspended' }, { status: 403 })
        : repositoryPage(['studio/office']);
    });
    expect(status).toBe(200);
    expect(body).toEqual({
      installations: [
        {
          account: 'account-1',
          manageUrl: 'https://github.com/settings/installations/1',
          repositories: [],
          suspended: true,
        },
        {
          account: 'account-2',
          manageUrl: 'https://github.com/settings/installations/2',
          repositories: ['studio/office'],
        },
      ],
    });
    expect(calls).toHaveLength(2);
  });

  const manyAccounts = (count: number) => (path: string) =>
    path === INSTALLATIONS
      ? installationPage(
          Array.from({ length: count }, (_, i) => installation(i + 1)),
        )
      : repositoryPage(['mira/office']);

  it('answers in full when the lookup needs exactly the request limit', async () => {
    const accounts = MAX_GITHUB_REQUESTS - 1;
    const { status, calls } = await list(manyAccounts(accounts));
    expect(status).toBe(200);
    expect(calls).toHaveLength(MAX_GITHUB_REQUESTS);
  });

  it.each([
    ['accounts', manyAccounts(MAX_GITHUB_REQUESTS)],
    [
      'pages',
      (path: string, page: number) =>
        path === INSTALLATIONS
          ? installationPage([installation(1)])
          : repositoryPage([`mira/page-${page}`], 1000, next),
    ],
  ])('gives no partial list when too many %s exceed the limit', async (_name, github) => {
    const { status, body, calls } = await list(github);
    expect(status).toBe(502);
    expect(body).toEqual({ error: 'failed', reason: 'too-large' });
    expect(calls).toHaveLength(MAX_GITHUB_REQUESTS);
  });

  const refusal = (status: number, headers = {}, message = 'Forbidden') =>
    Response.json({ message }, { status, headers });

  it.each([
    ['lost access', refusal(403, { 'x-ratelimit-remaining': '42' }), 403, 'revoked'],
    ['an empty quota', refusal(403, { 'x-ratelimit-remaining': '0' }), 502, 'failed'],
    ['a retry time', refusal(403, { 'retry-after': '60' }), 502, 'failed'],
    [
      'the secondary limit',
      refusal(403, {}, 'You have exceeded a secondary rate limit.'),
      502,
      'failed',
    ],
    ['too many requests', refusal(429), 502, 'failed'],
    ['a rejected token', refusal(401), 401, 'signed-out'],
    ['a redirect', refusal(302, { Location: 'https://evil.example' }), 502, 'failed'],
    ['no JSON', new Response('<!doctype html>'), 502, 'failed'],
    ['a missing list', Response.json({ total_count: 0 }), 502, 'failed'],
    ['a missing total', Response.json({ repositories: [] }), 502, 'failed'],
    ['a missing name', repositoryPage([undefined]), 502, 'failed'],
    ['an empty name', repositoryPage(['']), 502, 'failed'],
    ['a blank name', repositoryPage([' / ']), 502, 'failed'],
    ['a name without its owner', repositoryPage(['office']), 502, 'failed'],
    ['the name ./office', repositoryPage(['./office']), 502, 'failed'],
    ['the name ../office', repositoryPage(['../office']), 502, 'failed'],
    ['the name mira/.', repositoryPage(['mira/.']), 502, 'failed'],
    ['the name mira/..', repositoryPage(['mira/..']), 502, 'failed'],
    ['a repeated name', repositoryPage(['a/b', 'a/b']), 502, 'failed'],
  ])('tells the page about %s', async (_name, answer, status, error) => {
    const result = await list((path) =>
      path === INSTALLATIONS
        ? installationPage([installation(1), installation(2)])
        : path.includes('/1/')
          ? repositoryPage(['mira/office'])
          : answer,
    );
    expect(result).toMatchObject({ status, body: { error } });
    expect(result.body).toEqual({ error });
  });

  it.each([
    ['fails to answer', () => { throw new TypeError('network'); }],
    [
      'names a manage page elsewhere',
      () =>
        installationPage([
          installation(1, { html_url: 'javascript:alert(1)' }),
        ]),
    ],
    ['reports an installation it does not list', () => installationPage([], 1)],
    [
      'lists an installation twice',
      (path: string) =>
        path === INSTALLATIONS
          ? installationPage([installation(1), installation(1)])
          : repositoryPage(['mira/office']),
    ],
  ])('reports a failure when GitHub %s', async (_name, github) => {
    expect(await list(github)).toMatchObject({
      status: 502,
      body: { error: 'failed' },
    });
  });

  it.each([
    ['leaves out a reported repository', [3, 3], ['b/two']],
    ['reports a new total halfway', [3, 2], ['b/two']],
    ['repeats a repository on the next page', [2, 2], ['a/one']],
  ])('gives no partial list when GitHub %s', async (_name, totals, second) => {
    const { status, body } = await list((path, page) => {
      if (path === INSTALLATIONS) return installationPage([installation(1)]);
      return page === 1
        ? repositoryPage(['a/one'], totals[0], next)
        : repositoryPage(second, totals[1]);
    });
    expect(status).toBe(502);
    expect(body).toEqual({ error: 'failed' });
  });

  it('accepts every form of name that GitHub allows', async () => {
    const names = ['mira/.github', 'a-b/c.d_e-f', 'dev_corp/..x', '0x/1'];
    const { status, body } = await list((path) =>
      path === INSTALLATIONS
        ? installationPage([installation(1)])
        : repositoryPage(names),
    );
    expect(status).toBe(200);
    expect(body).toMatchObject({ installations: [{ repositories: names }] });
  });
});
