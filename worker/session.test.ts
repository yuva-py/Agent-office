import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createSession,
  deleteSession,
  openSession,
  sealSession,
  SESSION_MS,
} from './session';

const app = { clientId: 'dummy-app', clientSecret: 'dummy-client-secret' };
const NOW = Date.parse('2026-12-30T10:00:00Z');
const session = {
  token: 'dummy-github-token',
  login: 'mira',
  expiresAt: NOW + 1000,
};

function stubGitHub(answer: Response) {
  const github = vi.fn(
    async (_url: RequestInfo | URL, _init?: RequestInit) => answer,
  );
  vi.stubGlobal('fetch', github);
  return github;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('the sealed cookie', () => {
  it('opens to the same session and shows nothing from outside', async () => {
    const id = await sealSession(session, app.clientSecret);
    expect(await openSession(id, app.clientSecret, NOW)).toEqual(session);
    expect(id).toMatch(/^[\w-]+$/);
    const raw = atob(id.replaceAll('-', '+').replaceAll('_', '/'));
    expect(raw).not.toContain(session.token);
    expect(raw).not.toContain(session.login);
  });

  it('never seals the same session the same way twice', async () => {
    const first = await sealSession(session, app.clientSecret);
    expect(await sealSession(session, app.clientSecret)).not.toBe(first);
  });

  it('refuses a cookie with any one character changed', async () => {
    const id = await sealSession(session, app.clientSecret);
    for (const at of [0, 20, Math.floor(id.length / 2), id.length - 3]) {
      const other = id[at] === 'A' ? 'B' : 'A';
      const changed = id.slice(0, at) + other + id.slice(at + 1);
      expect(await openSession(changed, app.clientSecret, NOW)).toBeNull();
    }
  });

  it('refuses another key, junk and no cookie at all', async () => {
    const id = await sealSession(session, app.clientSecret);
    expect(await openSession(id, 'another-secret', NOW)).toBeNull();
    expect(await openSession('not a cookie', app.clientSecret, NOW)).toBeNull();
    expect(await openSession(null, app.clientSecret, NOW)).toBeNull();
  });

  it('stops opening at the moment the session ends', async () => {
    const id = await sealSession(session, app.clientSecret);
    const at = (ms: number) => openSession(id, app.clientSecret, ms);
    expect(await at(session.expiresAt - 1)).not.toBeNull();
    expect(await at(session.expiresAt)).toBeNull();
  });
});

describe('createSession', () => {
  it('asks GitHub for the login and lasts 8 hours', async () => {
    vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
    const github = stubGitHub(Response.json({ login: 'mira' }));
    const created = await createSession(session.token, app);
    expect(created).toMatchObject({
      login: 'mira',
      expiresAt: NOW + SESSION_MS,
    });
    const request = new Request(...github.mock.calls[0]!);
    expect(request.url).toBe('https://api.github.com/user');
    expect(request.headers.get('Authorization')).toBe(
      `Bearer ${session.token}`,
    );
    expect(await openSession(created.id, app.clientSecret)).toEqual({
      token: session.token,
      login: 'mira',
      expiresAt: NOW + SESSION_MS,
    });
  });

  it('fails when GitHub does not name the user', async () => {
    stubGitHub(Response.json({ message: 'Bad credentials' }, { status: 401 }));
    await expect(createSession(session.token, app)).rejects.toThrow();
  });
});

describe('deleteSession', () => {
  const sealed = () =>
    sealSession(
      { ...session, expiresAt: Date.now() + 60_000 },
      app.clientSecret,
    );

  it('cancels exactly this token, as the app', async () => {
    const github = stubGitHub(new Response(null, { status: 204 }));
    await deleteSession(await sealed(), app);
    const request = new Request(...github.mock.calls[0]!);
    expect(request.method).toBe('DELETE');
    expect(request.url).toBe(
      'https://api.github.com/applications/dummy-app/token',
    );
    expect(request.headers.get('Authorization')).toBe(
      `Basic ${btoa('dummy-app:dummy-client-secret')}`,
    );
    expect(await request.json()).toEqual({ access_token: session.token });
  });

  it('accepts a token GitHub has already forgotten', async () => {
    stubGitHub(new Response(null, { status: 404 }));
    await expect(deleteSession(await sealed(), app)).resolves.toBeUndefined();
  });

  it('reports a token GitHub did not cancel', async () => {
    stubGitHub(new Response(null, { status: 500 }));
    await expect(deleteSession(await sealed(), app)).rejects.toThrow();
  });

  it('does not bother GitHub about a cookie it cannot open', async () => {
    const github = stubGitHub(new Response(null, { status: 204 }));
    await deleteSession('forged', app);
    expect(github).not.toHaveBeenCalled();
  });
});
