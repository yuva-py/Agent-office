import type { AuthResult } from '../state/auth';

type Fetch = typeof fetch;

const FAILED: AuthResult = { error: 'failed' };

async function readResult(request: Promise<Response>): Promise<AuthResult> {
  try {
    const response = await request;
    return response.ok ? ((await response.json()) as AuthResult) : FAILED;
  } catch {
    return FAILED;
  }
}

/** Asks the Worker who is signed in. Never rejects. */
export function readSession(doFetch: Fetch = fetch): Promise<AuthResult> {
  return readResult(doFetch('/auth/session'));
}

/**
 * Finishes a sign-in when GitHub has just sent the browser back, otherwise
 * reads the current session. `clearUrl` runs first, so the code and state are
 * out of the address bar and history before anything else happens.
 */
export async function resolveSession(
  url: URL,
  clearUrl: () => void,
  doFetch: Fetch = fetch,
): Promise<AuthResult> {
  if (url.pathname !== '/auth/callback') return readSession(doFetch);
  clearUrl();
  const error = url.searchParams.get('error');
  if (error === 'access_denied') return { error: 'cancelled' };
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  if (error || !code || !state) return FAILED;
  return readResult(
    doFetch('/auth/exchange', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, state }),
    }),
  );
}

export type LogoutResult = 'done' | 'token-still-valid' | 'still-signed-in';

export async function signOut(doFetch: Fetch = fetch): Promise<LogoutResult> {
  try {
    const response = await doFetch('/auth/logout', { method: 'POST' });
    if (response.ok) return 'done';
    // The Worker answers 502 after clearing the cookie
    return response.status === 502 ? 'token-still-valid' : 'still-signed-in';
  } catch {
    return 'still-signed-in';
  }
}
