import { afterEach, describe, expect, it, vi } from 'vitest';
import { handleAuth } from './auth';
import type { AuthDeps } from './auth';

const ORIGIN = 'https://office.example';

function setup(changes: Partial<AuthDeps> = {}) {
  const github = vi.fn();
  vi.stubGlobal('fetch', github);
  const deps: AuthDeps = {
    appOrigin: ORIGIN,
    clientId: 'dummy-app',
    clientSecret: 'dummy-client-secret',
    consumeState: vi.fn(async () => true),
    createSession: vi.fn(),
    deleteSession: vi.fn(),
    ...changes,
  };
  const send = (path: string, body: string, headers: HeadersInit = {}) =>
    handleAuth(
      new Request(ORIGIN + path, {
        method: 'POST',
        headers: { Origin: ORIGIN, ...headers },
        body,
      }),
      deps,
    );
  return { deps, github, send };
}

afterEach(() => vi.unstubAllGlobals());

describe('handleAuth', () => {
  it('stays locked when the state storage is down', async () => {
    const { github, send } = setup({
      consumeState: () => Promise.reject(new Error('storage down')),
    });
    const response = await send('/auth/exchange', '{"code":"c","state":"s"}');
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: 'failed' });
    expect(github).not.toHaveBeenCalled();
  });

  it.each(['', 'null', '[]', '{"code":"c"}', '{"code":1,"state":"s"}'])(
    'refuses the body %j without using up a state',
    async (body) => {
      const { deps, github, send } = setup();
      expect((await send('/auth/exchange', body)).status).toBe(400);
      expect(deps.consumeState).not.toHaveBeenCalled();
      expect(github).not.toHaveBeenCalled();
    },
  );

  it('refuses a request that names no origin', async () => {
    const { deps } = setup();
    const request = new Request(`${ORIGIN}/auth/logout`, { method: 'POST' });
    expect((await handleAuth(request, deps)).status).toBe(403);
  });

  it('signs out a browser that has no session', async () => {
    const { deps, send } = setup();
    const response = await send('/auth/logout', '', { Cookie: 'other=1' });
    expect(response.status).toBe(200);
    expect(deps.deleteSession).not.toHaveBeenCalled();
  });
});
