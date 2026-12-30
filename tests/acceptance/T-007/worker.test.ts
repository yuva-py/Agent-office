import { mkdirSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestHarness } from 'wrangler';
import base from '../../../src/source/__fixtures__/base.json';
import { sealSession } from '../../../worker/session';

// Builder: expose GET /auth/repos/:owner/:repo/<office read> in worker/index.ts.
// Use T-006's installation evidence, even for publicly readable repositories.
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
const repo = 'mira/office';
const mailbox = '/git/ref/heads/office/mailbox';
const fixtures: Record<string, { body: unknown }> = {
  ...base,
  '/git/ref/heads/task/T-007-authenticated-reads': {
    body: { ref: 'refs/heads/task/T-007-authenticated-reads', object: { sha: 'a'.repeat(40) } },
  },
};
const quota = {
  'x-ratelimit-limit': '5000',
  'x-ratelimit-remaining': '4812',
  'x-ratelimit-reset': '1893456000',
};
const calls: Request[] = [];
let session: string;
let access: 'allowed' | 'removed' | 'suspended' | 'failed' | 'incomplete';
let readStatus: number;

// GitHub is the only mock. The Worker, cookie and routing are real.
async function github(...args: Parameters<typeof fetch>) {
  const request = new Request(...args);
  calls.push(request);
  const { pathname, search } = new URL(request.url);
  if (pathname === '/user/installations') {
    if (access === 'failed') return new Response(null, { status: 503 });
    return Response.json({ total_count: 1, installations: [{
      id: 12, account: { login: 'mira', type: 'User' },
      html_url: 'https://github.com/settings/installations/12',
      suspended_at: access === 'suspended' ? '2026-12-30T10:00:00Z' : null,
    }] });
  }
  if (pathname === '/user/installations/12/repositories') {
    const repositories = access === 'removed' ? [] : [{ id: 42, full_name: repo }];
    const total_count = access === 'incomplete' ? 2 : repositories.length;
    return Response.json({ total_count, repositories });
  }
  if (readStatus !== 200) {
    const headers = readStatus === 429
      ? { ...quota, 'x-ratelimit-remaining': '0', 'retry-after': '60' }
      : {};
    return Response.json({ message: secret }, { status: readStatus, headers });
  }
  // Public content is readable even when the installation does not grant it.
  const path = pathname.replace(/^\/repos\/[^/]+\/[^/]+/, '') + search;
  const hit = fixtures[path];
  if (!hit) return new Response(null, { status: 404 });
  const headers = { ...quota, 'x-debug': token };
  return typeof hit.body === 'string'
    ? new Response(hit.body, { headers })
    : Response.json(hit.body, { headers });
}

async function cookie(expiresAt: number) {
  const id = await sealSession({ login: 'mira', token, expiresAt }, secret);
  return 'session=' + id;
}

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
  access = 'allowed';
  readStatus = 200;
});

afterAll(async () => {
  await server.close();
  vi.unstubAllGlobals();
});

function reads() {
  return calls.filter(call => new URL(call.url).pathname.startsWith('/repos/'));
}

async function send(path = mailbox, name = repo, auth = session, method = 'GET') {
  const start = calls.length;
  const route = '/auth/repos/' + name + path;
  const accept = path.startsWith('/git/blobs/')
    ? 'application/vnd.github.raw+json'
    : 'application/vnd.github+json';
  const response = await server.fetch(origin + route, {
    method, redirect: 'manual', headers: { Cookie: auth, Origin: origin, Accept: accept },
  });
  const text = await response.text();
  const visible = text + JSON.stringify([...response.headers]);
  expect(visible).not.toContain(token);
  expect(visible).not.toContain(secret);
  for (const call of calls.slice(start)) {
    expect(call.method).toBe('GET');
    expect(new URL(call.url).origin).toBe('https://api.github.com');
    expect(call.headers.get('authorization')).toBe('Bearer ' + token);
    expect(call.headers.has('cookie')).toBe(false);
    expect(call.url).not.toContain(token);
  }
  return { status: response.status, headers: response.headers, text };
}

describe('T-007 — authenticated Worker reads', () => {
  it('forwards every office read with the user token, including raw blobs and quota headers', async () => {
    for (const [path, { body }] of Object.entries(fixtures)) {
      const result = await send(path);
      expect(result.status, path).toBe(200);
      expect(result.headers.get('cache-control')).toContain('no-store');
      for (const [name, value] of Object.entries(quota)) {
        expect(result.headers.get(name)).toBe(value);
      }
      const upstream = reads().at(-1)!;
      expect(upstream.url).toBe('https://api.github.com/repos/' + repo + path);
      if (typeof body === 'string') {
        expect(upstream.headers.get('accept')).toContain('application/vnd.github.raw');
        expect(result.text).toBe(body);
      } else {
        expect(JSON.parse(result.text)).toEqual(body);
      }
    }
    expect(reads()).toHaveLength(Object.keys(fixtures).length);
  });

  it('requires a valid session before contacting GitHub', async () => {
    for (const auth of ['', 'session=invalid', await cookie(Date.now() - 1000)]) {
      expect((await send(mailbox, repo, auth)).status).toBe(401);
    }
    expect(calls).toHaveLength(0);
  });

  it('refuses every office read for an unlisted repo, even a public one', async () => {
    for (const path of Object.keys(fixtures)) {
      expect((await send(path, 'mira/unlisted')).status, path).toBe(403);
    }
    expect(reads()).toHaveLength(0);
  });

  it('denies a repository with the same name under a different owner', async () => {
    expect((await send(mailbox, 'studio/office')).status).toBe(403);
    expect(reads()).toHaveLength(0);
  });

  it.each([
    ['removed', 403], ['suspended', 403], ['failed', 502], ['incomplete', 502],
  ] as const)(
    'stops reading after a successful lookup when the next access check is %s',
    async (change, expected) => {
      expect((await send()).status).toBe(200);
      calls.length = 0;
      access = change;
      expect((await send()).status).toBe(expected);
      expect(reads()).toHaveLength(0);
    },
  );

  it('permits only GET and only the endpoints used by the office', async () => {
    expect((await send()).status).toBe(200);
    calls.length = 0;
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      expect([404, 405]).toContain((await send(mailbox, repo, session, method)).status);
    }
    for (const path of ['/issues', '/actions/runs', '/contents/README.md']) {
      expect([400, 403, 404]).toContain((await send(path)).status);
    }
    expect(reads()).toHaveLength(0);
  });

  it('keeps a missing branch distinct from denied access for a verified repo', async () => {
    expect((await send()).status).toBe(200);
    calls.length = 0;
    const missing = '/git/ref/heads/task/not-started';
    expect((await send(missing)).status).toBe(404);
    expect(reads().map(call => new URL(call.url).pathname)).toEqual(['/repos/' + repo + missing]);
  });

  it.each([401, 403, 429, 503])('never retries a GitHub %i anonymously', async (status) => {
    readStatus = status;
    const result = await send();
    if (status === 503) expect([502, 503]).toContain(result.status);
    else expect(result.status).toBe(status);
    expect(reads()).toHaveLength(1);
    if (status === 429) {
      expect(result.headers.get('retry-after')).toBe('60');
      expect(result.headers.get('x-ratelimit-remaining')).toBe('0');
    }
  });
});
