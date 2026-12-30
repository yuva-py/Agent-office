import { describe, expect, it, vi } from 'vitest';
import { resolveSession, signOut } from './session';

const user = { login: 'mira', expiresAt: 1 };

function setup(answer: () => Promise<Response>) {
  const events: string[] = [];
  const doFetch = vi.fn(async (url: RequestInfo | URL, _init?: RequestInit) => {
    events.push(`fetch ${String(url)}`);
    return answer();
  });
  const resolve = (path: string) =>
    resolveSession(
      new URL(path, 'https://office.example'),
      () => events.push('clear url'),
      doFetch,
    );
  return { doFetch, events, resolve };
}

describe('resolveSession', () => {
  it('reads the current session on an ordinary visit', async () => {
    const { events, resolve } = setup(async () => Response.json(user));
    expect(await resolve('/')).toEqual(user);
    expect(events).toEqual(['fetch /auth/session']);
  });

  it('clears the address bar before it exchanges the code', async () => {
    const { doFetch, events, resolve } = setup(async () => Response.json(user));
    expect(await resolve('/auth/callback?code=c1&state=s1')).toEqual(user);
    expect(events).toEqual(['clear url', 'fetch /auth/exchange']);
    const init = doFetch.mock.calls[0]![1]!;
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({ code: 'c1', state: 's1' });
  });

  it.each([
    ['/auth/callback?error=access_denied&state=s1', 'cancelled'],
    ['/auth/callback?error=redirect_uri_mismatch&state=s1', 'failed'],
    ['/auth/callback?code=c1', 'failed'],
    ['/auth/callback?state=s1', 'failed'],
  ])('contacts nobody for %s', async (path, error) => {
    const { events, resolve } = setup(async () => Response.json(user));
    expect(await resolve(path)).toEqual({ error });
    expect(events).toEqual(['clear url']);
  });

  it.each([
    ['a refusal', async () => Response.json(user, { status: 400 })],
    ['a page instead of JSON', async () => new Response('<!doctype html>')],
    ['no network', () => Promise.reject(new TypeError('offline'))],
  ])('stays locked after %s', async (_name, answer) => {
    const { resolve } = setup(answer);
    expect(await resolve('/')).toEqual({ error: 'failed' });
  });
});

describe('signOut', () => {
  it.each([
    [200, 'done'],
    [502, 'token-still-valid'],
    [403, 'still-signed-in'],
    [500, 'still-signed-in'],
  ])('reads a %i answer as %s', async (status, result) => {
    expect(await signOut(async () => new Response('{}', { status }))).toBe(
      result,
    );
  });

  it('does not claim a sign-out when the network is down', async () => {
    const offline = () => Promise.reject(new TypeError('offline'));
    expect(await signOut(offline)).toBe('still-signed-in');
  });
});
