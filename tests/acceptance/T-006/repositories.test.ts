import { mkdirSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestHarness } from 'wrangler';
import { sealSession } from '../../../worker/session';

// Builder: add GET /auth/repositories to worker/index.ts. Exercise the
// deployed entry point so routing and the real session check are covered.
const origin = 'http://office.example';
const secret = 'dummy-client-secret';
const token = 'dummy-user-token';
const server = createTestHarness({
  workers: [{
    configPath: './wrangler.jsonc',
    vars: { GITHUB_CLIENT_ID: 'dummy-app' },
    secrets: { GITHUB_CLIENT_SECRET: secret },
  }],
});

const installs = '/user/installations';
const repos = (id: number) => `${installs}/${id}/repositories`;
const personal = {
  id: 12, account: { login: 'mira', type: 'User' },
  html_url: 'https://github.com/settings/installations/12',
};
const team = {
  id: 34, account: { login: 'studio', type: 'Organization' },
  html_url: 'https://github.com/organizations/studio/settings/installations/34',
};

// Each fixture is one GitHub page. Match by endpoint and page, independent
// of request order and the Worker's choice of per_page.
const pages = new Map<string, Response>();
const calls: Request[] = [];
function paginate(path: string, ...batches: object[][]) {
  const field = path === installs ? 'installations' : 'repositories';
  const total_count = batches.flat().length;
  batches.forEach((rows, index) => {
    const headers = new Headers();
    if (index + 1 < batches.length) {
      headers.set('Link', `<https://api.github.com${path}?page=${index + 2}>; rel="next"`);
    }
    pages.set(`${path}:${index + 1}`, Response.json({ total_count, [field]: rows }, { headers }));
  });
}

function pageKey(request: Request) {
  const url = new URL(request.url);
  return `${url.pathname}:${url.searchParams.get('page') ?? '1'}`;
}

async function github(...args: Parameters<typeof fetch>) {
  const request = new Request(...args);
  calls.push(request);
  return pages.get(pageKey(request))?.clone() ?? new Response('Unexpected GitHub request', { status: 500 });
}

const cookie = async (expiresAt: number) =>
  'session=' + await sealSession({ login: 'mira', token, expiresAt }, secret);
let session: string;

beforeAll(async () => {
  mkdirSync('dist', { recursive: true });
  vi.stubGlobal('fetch', github);
  await server.listen();
  session = await cookie(Date.now() + 600_000);
  const check = await server.fetch(origin + '/auth/session', { headers: { Cookie: session } });
  expect(await check.json()).toMatchObject({ login: 'mira' });
}, 60_000);

beforeEach(() => {
  calls.length = 0;
  pages.clear();
});

afterAll(async () => {
  await server.close();
  vi.unstubAllGlobals();
});

async function list(status: number, browserCookie = session) {
  const response = await server.fetch(origin + '/auth/repositories', {
    headers: { Cookie: browserCookie },
  });
  expect(response.status, 'GET /auth/repositories').toBe(status);
  expect(response.headers.get('cache-control')).toContain('no-store');
  const body = await response.text();
  const visible = body + JSON.stringify([...response.headers]);
  for (const value of [token, secret, session.slice('session='.length)]) {
    expect(visible).not.toContain(value);
  }
  expect(calls.map(pageKey).sort()).toEqual([...pages.keys()].sort());
  for (const call of calls) {
    expect(call.method).toBe('GET');
    expect(new URL(call.url).origin).toBe('https://api.github.com');
    expect(call.url).not.toContain(token);
    expect(call.headers.get('authorization')).toBe(`Bearer ${token}`);
  }
  return JSON.parse(body);
}

describe('T-006 — repositories available to the signed-in user', () => {
  it('distinguishes no installation from a failed lookup and refuses writes', async () => {
    paginate(installs, []);
    expect(await list(200)).toEqual({ installations: [] });
    const write = await server.fetch(origin + '/auth/repositories', {
      method: 'POST', headers: { Cookie: session, Origin: origin },
    });
    expect([404, 405]).toContain(write.status);
    expect(calls.map(call => new URL(call.url).pathname)).toEqual([installs]);
  });

  it('keeps the settings link for an installation with no accessible repositories', async () => {
    paginate(installs, [personal]);
    paginate(repos(12), []);
    expect(await list(200)).toEqual({ installations: [
      { account: 'mira', manageUrl: personal.html_url, repositories: [] },
    ] });
  });

  it('reads every page of both endpoints using only the user token', async () => {
    const lab = {
      id: 56, account: { login: 'lab', type: 'Organization' },
      html_url: 'https://github.com/organizations/lab/settings/installations/56',
    };
    paginate(installs, [personal, lab], [team]);
    paginate(repos(12), [{ id: 1, full_name: 'mira/office', private: true }]);
    paginate(repos(56), []);
    paginate(repos(34), [{ id: 2, full_name: 'studio/office' }], [{ id: 3, full_name: 'studio/tools' }]);
    const result = await list(200);
    expect(result.installations).toHaveLength(3);
    expect(result.installations).toEqual(expect.arrayContaining([
      { account: 'mira', manageUrl: personal.html_url, repositories: ['mira/office'] },
      { account: 'lab', manageUrl: lab.html_url, repositories: [] },
      { account: 'studio', manageUrl: team.html_url, repositories: ['studio/office', 'studio/tools'] },
    ]));
  });

  it('rejects missing and expired sessions before any GitHub request', async () => {
    expect(await list(401, await cookie(Date.now() - 1000))).toEqual({ error: 'signed-out' });
    expect(await list(401, '')).toEqual({ error: 'signed-out' });
  });

  it('requires sign-in again when GitHub rejects the user token', async () => {
    pages.set(`${installs}:1`, Response.json({ message: 'Bad credentials' }, { status: 401 }));
    expect(await list(401)).toEqual({ error: 'signed-out' });
  });

  it.each([403, 404])('reports lost installation access on GitHub %i', async (status) => {
    paginate(installs, [team]);
    const message = status === 403 ? 'Resource not accessible by integration' : 'Not Found';
    pages.set(`${repos(34)}:1`, Response.json({ message }, { status }));
    expect(await list(403)).toEqual({ error: 'revoked' });
  });

  it('treats a GitHub rate limit as a temporary failure', async () => {
    pages.set(`${installs}:1`, Response.json({ message: 'API rate limit exceeded' }, {
      status: 403, headers: { 'X-RateLimit-Remaining': '0' },
    }));
    expect(await list(502)).toEqual({ error: 'failed' });
  });

  it('discards partial results and upstream details if a later page fails', async () => {
    paginate(installs, [team]);
    paginate(repos(34), [{ id: 2, full_name: 'studio/office' }], [{ id: 3, full_name: 'studio/tools' }]);
    pages.set(`${repos(34)}:2`, Response.json({ message: token }, { status: 503 }));
    expect(await list(502)).toEqual({ error: 'failed' });
  });
});
