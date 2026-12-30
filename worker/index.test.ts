import { mkdirSync } from 'node:fs';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { createTestHarness } from 'wrangler';

// Runs the real Worker and the real Durable Object in Cloudflare's local
// runtime, set up by wrangler.jsonc. Only GitHub is replaced.
const ORIGIN = 'http://office.example'; // the local runtime has no TLS
const TOKEN = 'dummy-github-token';
const SECRET = 'dummy-client-secret';

const server = createTestHarness({
  workers: [
    {
      configPath: './wrangler.jsonc',
      vars: { GITHUB_CLIENT_ID: 'dummy-app' },
      secrets: { GITHUB_CLIENT_SECRET: SECRET },
    },
  ],
});

let calls: string[] = [];
let revokeStatus = 204;

async function github(...args: Parameters<typeof fetch>): Promise<Response> {
  const request = new Request(...args);
  const { pathname } = new URL(request.url);
  if (pathname === '/login/oauth/access_token') {
    const code = new URLSearchParams(await request.text()).get('code');
    calls.push(`exchange ${code}`);
    return Response.json({ access_token: TOKEN });
  }
  calls.push(`${request.method} ${pathname}`);
  if (pathname === '/user') return Response.json({ login: 'mira' });
  return new Response(null, { status: revokeStatus });
}

beforeAll(async () => {
  // wrangler.jsonc points at the built page, which these tests do not need
  mkdirSync('dist', { recursive: true });
  // The Worker's outgoing requests pass through this process
  vi.stubGlobal('fetch', github);
  await server.listen();
}, 60_000);

afterAll(async () => {
  await server.close();
  vi.unstubAllGlobals();
});

beforeEach(() => {
  calls = [];
  revokeStatus = 204;
});

const get = (path: string, cookie = '') =>
  server.fetch(ORIGIN + path, {
    headers: { Cookie: cookie },
    redirect: 'manual',
  });

const post = (path: string, body: object, cookie = '', from = ORIGIN) =>
  server.fetch(ORIGIN + path, {
    method: 'POST',
    headers: { Origin: from, Cookie: cookie },
    body: JSON.stringify(body),
  });

async function startLogin() {
  const response = await get('/auth/login');
  const location = new URL(response.headers.get('Location')!);
  const setCookie = response.headers.get('Set-Cookie')!;
  return {
    response,
    location,
    setCookie,
    cookie: setCookie.split(';')[0]!,
    state: location.searchParams.get('state')!,
  };
}

async function signIn() {
  const { cookie, state } = await startLogin();
  const response = await post('/auth/exchange', { code: 'c1', state }, cookie);
  const session = response.headers
    .getSetCookie()
    .find((line) => line.startsWith('session='))!;
  return { response, session: session.split(';')[0]! };
}

describe('the Worker', () => {
  it('sends the browser to GitHub with a fresh state each time', async () => {
    const first = await startLogin();
    expect(first.response.status).toBe(302);
    expect(first.location.origin + first.location.pathname).toBe(
      'https://github.com/login/oauth/authorize',
    );
    expect(Object.fromEntries(first.location.searchParams)).toEqual({
      client_id: 'dummy-app',
      redirect_uri: `${ORIGIN}/auth/callback`,
      state: first.state,
    });
    expect(first.setCookie).toMatch(/HttpOnly; Secure; SameSite=Lax/);
    expect((await startLogin()).state).not.toBe(first.state);
  });

  it('lets one of many simultaneous exchanges reach GitHub', async () => {
    // Several rounds: a race that loses once in a while must still show up
    for (let round = 0; round < 10; round += 1) {
      calls = [];
      const { cookie, state } = await startLogin();
      const statuses = await Promise.all(
        Array.from({ length: 20 }, async (_, n) => {
          const body = { code: `code-${n}`, state };
          const response = await post('/auth/exchange', body, cookie);
          await response.text();
          return response.status;
        }),
      );
      expect(statuses.sort()).toEqual([200, ...Array(19).fill(400)]);
      expect(calls.filter((call) => call.startsWith('exchange'))).toHaveLength(
        1,
      );
    }
  }, 30_000);

  it('refuses a state from another browser and leaves it usable', async () => {
    const { cookie, state } = await startLogin();
    const other = await startLogin();
    const stolen = await post(
      '/auth/exchange',
      { code: 'c1', state },
      other.cookie,
    );
    expect(stolen.status).toBe(400);
    expect(calls).toEqual([]);
    const own = await post('/auth/exchange', { code: 'c1', state }, cookie);
    expect(own.status).toBe(200);
  });

  it('refuses a state nobody issued, even with a matching cookie', async () => {
    const response = await post(
      '/auth/exchange',
      { code: 'c1', state: 'made-up' },
      '__Host-oauth-state=made-up',
    );
    expect(response.status).toBe(400);
    expect(calls).toEqual([]);
  });

  it('refuses a state once its time is up', async () => {
    type States = {
      getByName: (name: string) => {
        issue: (expiresAt: number) => Promise<void>;
        consume: () => Promise<boolean>;
      };
    };
    const { STATES } = await server.getWorker<{ STATES: States }>().getEnv();
    await STATES.getByName('fresh').issue(Date.now() + 60_000);
    expect(await STATES.getByName('fresh').consume()).toBe(true);
    await STATES.getByName('old').issue(Date.now() + 100);
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(await STATES.getByName('old').consume()).toBe(false);
  });

  it('keeps the session across requests without showing the token', async () => {
    const { response, session } = await signIn();
    const cookies = response.headers.getSetCookie();
    expect(cookies).toContainEqual(
      expect.stringMatching(/^__Host-oauth-state=;.*Max-Age=0/),
    );
    const user = await response.json();
    const seen = JSON.stringify([user, ...response.headers]);
    expect(seen).not.toContain(TOKEN);
    expect(seen).not.toContain(SECRET);
    expect(user).toEqual({ login: 'mira', expiresAt: expect.any(Number) });
    expect(await (await get('/auth/session', session)).json()).toEqual(user);
  });

  it('reports no session without a cookie or with a forged one', async () => {
    expect(await (await get('/auth/session')).json()).toBeNull();
    expect(
      await (await get('/auth/session', 'session=forged')).json(),
    ).toBeNull();
  });

  it('cancels the token at GitHub on sign-out', async () => {
    const { session } = await signIn();
    calls = [];
    const response = await post('/auth/logout', {}, session);
    expect(response.status).toBe(200);
    expect(response.headers.get('Set-Cookie')).toMatch(/^session=;.*Max-Age=0/);
    expect(calls).toEqual(['DELETE /applications/dummy-app/token']);
  });

  it('clears the cookie even when GitHub cannot cancel the token', async () => {
    const { session } = await signIn();
    revokeStatus = 500;
    const response = await post('/auth/logout', {}, session);
    expect(response.status).toBe(502);
    expect(response.headers.get('Set-Cookie')).toMatch(/^session=;.*Max-Age=0/);
  });

  it('gives another site nothing and spoils no sign-in', async () => {
    const { cookie, state } = await startLogin();
    const foreign = await post(
      '/auth/exchange',
      { code: 'c1', state },
      cookie,
      'https://evil.example',
    );
    expect(foreign.status).toBe(403);
    expect(foreign.headers.get('Set-Cookie')).toBeNull();
    const own = await post('/auth/exchange', { code: 'c1', state }, cookie);
    expect(own.status).toBe(200);
  });

  it('answers 404 for anything else under /auth', async () => {
    expect((await get('/auth/other')).status).toBe(404);
    expect((await post('/auth/other', {})).status).toBe(404);
  });
});
