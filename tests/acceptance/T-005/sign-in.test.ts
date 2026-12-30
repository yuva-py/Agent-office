/// <reference types="vite/client" />
import { afterEach, describe, expect, it, vi } from 'vitest';

const now = Date.parse('2026-12-30T10:00:00Z');
const user = { login: 'mira', expiresAt: now + 60_000 };
const origin = 'https://office.example';
const secret = 'dummy-client-secret';
const token = 'dummy-github-token';

// Builder: export deriveAuthView(result, nowMs) from src/state/auth.ts and
// handleAuth(request, deps) from worker/auth.ts. Globs let Vitest collect
// every case before these files exist. Missing exports fail explicitly.
type Result = typeof user | { error: 'cancelled' | 'failed' } | null;
type Derive = (result: Result, nowMs: number) => unknown;
type Handle = (req: Request, deps: ReturnType<typeof setup>['deps']) => Promise<Response>;
const [derive] = Object.values(import.meta.glob<Derive>('/src/state/auth.ts', {
  eager: true, import: 'deriveAuthView',
}));
const [handle] = Object.values(import.meta.glob<Handle>('/worker/auth.ts', {
  eager: true, import: 'handleAuth',
}));

function view(result: Result, at = now) {
  expect(derive, 'src/state/auth.ts must export deriveAuthView').toBeTypeOf('function');
  return derive!(result, at);
}

function setup() {
  // Simulate atomic one-time storage for this browser and a server-side
  // session issuer. Only an opaque session ID belongs in the cookie.
  const pending = new Set(['issued']);
  const deps = {
    appOrigin: origin, clientId: 'dummy-app', clientSecret: secret,
    consumeState: async (state: string) => pending.delete(state),
    createSession: vi.fn(async (_token: string) => ({ id: 'opaque-id', ...user })),
    deleteSession: vi.fn(async (_id: string) => {}),
  };
  const github = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) =>
    Response.json({ access_token: token, token_type: 'bearer' }),
  );
  vi.stubGlobal('fetch', github);

  async function post(path: string, body: object, from = origin, cookie = '') {
    expect(handle, 'worker/auth.ts must export handleAuth').toBeTypeOf('function');
    const response = await handle!(new Request(origin + path, {
      method: 'POST',
      headers: { Origin: from, Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }), deps);
    const headers = JSON.stringify([...response.headers]);
    const visible = headers + response.statusText + (await response.clone().text());
    expect(visible).not.toContain(secret);
    expect(visible).not.toContain(token);
    return response;
  }
  const exchange = (state = 'issued', from = origin, code = 'dummy-code') =>
    post('/auth/exchange', { code, state }, from);
  return { deps, github, post, exchange };
}

afterEach(() => vi.unstubAllGlobals());

const signedOut = { status: 'signed-out', login: null, canEnter: false };

describe('T-005 — GitHub App sign-in', () => {
  it('exchanges the code once and opens the office under the GitHub login', async () => {
    const { exchange, github, deps } = setup();
    const response = await exchange();
    expect(response.ok).toBe(true);
    expect(github).toHaveBeenCalledTimes(1);
    const request = new Request(...github.mock.calls[0]!);
    expect(request.url).toBe('https://github.com/login/oauth/access_token');
    expect(request.method).toBe('POST');
    const body = await request.text();
    const fields = body.startsWith('{') ? JSON.parse(body) : Object.fromEntries(new URLSearchParams(body));
    expect(fields).toMatchObject({
      client_id: deps.clientId, client_secret: secret, code: 'dummy-code',
    });
    expect(deps.createSession).toHaveBeenCalledWith(token);
    const cookie = response.headers.get('set-cookie');
    expect(cookie).toMatch(/^session=opaque-id;/);
    expect(cookie).toMatch(/;\s*Path=\/(?:;|$)/i);
    expect(cookie).toMatch(/;\s*HttpOnly\b/i);
    expect(cookie).toMatch(/;\s*Secure\b/i);
    const result = await response.json();
    expect(result).toEqual(user);
    expect(view(result)).toMatchObject({ status: 'signed-in', login: 'mira', canEnter: true });
  });

  it('blocks entry before sign-in and at session expiry', () => {
    expect(view(null)).toMatchObject(signedOut);
    expect(view(user, user.expiresAt)).toMatchObject(signedOut);
  });

  it('explains a cancelled login and keeps the office locked', () => {
    expect(view({ error: 'cancelled' })).toMatchObject({
      ...signedOut, message: expect.stringMatching(/cancel/i),
    });
  });

  it('reports a failed exchange without forwarding GitHub error details or credentials', async () => {
    const { github, exchange, deps } = setup();
    github.mockResolvedValueOnce(Response.json({
      error: 'bad_verification_code', error_description: secret,
    }, { headers: { 'X-Debug': token } }));
    const response = await exchange();
    expect(response.ok).toBe(false);
    expect(deps.createSession).not.toHaveBeenCalled();
    const result = await response.json();
    expect(result).toEqual({ error: 'failed' });
    expect(view(result)).toMatchObject({
      ...signedOut, message: expect.stringMatching(/fail|try again/i),
    });
  });

  it('rejects a lookalike origin before contacting GitHub', async () => {
    const { exchange, github, deps } = setup();
    expect((await exchange('issued', origin + '.invalid')).status).toBe(403);
    expect(github).not.toHaveBeenCalled();
    expect(deps.createSession).not.toHaveBeenCalled();
  });

  it('rejects unknown and reused state before exchanging another code', async () => {
    const { exchange, github, deps } = setup();
    expect((await exchange('wrong')).status).toBe(400);
    expect(github).not.toHaveBeenCalled();
    expect((await exchange()).ok).toBe(true);
    expect((await exchange('issued', origin, 'another-code')).status).toBe(400);
    expect(github).toHaveBeenCalledTimes(1);
    expect(deps.createSession).toHaveBeenCalledTimes(1);
  });

  it('signs out by deleting the session and expiring its browser cookie', async () => {
    const { post, exchange, deps } = setup();
    const login = await exchange();
    const session = login.headers.get('set-cookie')?.split(';')[0];
    expect(session).toBe('session=opaque-id');
    const response = await post('/auth/logout', {}, origin, session);
    expect(response.ok).toBe(true);
    expect(deps.deleteSession).toHaveBeenCalledWith('opaque-id');
    const cookie = response.headers.get('set-cookie');
    expect(cookie).toMatch(/^session=;/);
    expect(cookie).toMatch(/;\s*Path=\/(?:;|$)/i);
    expect(cookie).toMatch(/;\s*Max-Age=0\b/i);
    expect(view(null)).toMatchObject(signedOut);
  });
});
