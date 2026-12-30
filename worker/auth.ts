export interface Session {
  /** What goes in the cookie. It means nothing to page code. */
  id: string;
  login: string;
  expiresAt: number; // milliseconds since 1970
}

export interface AuthDeps {
  appOrigin: string;
  clientId: string;
  clientSecret: string;
  /** True once per issued state, false ever after. */
  consumeState: (state: string) => Promise<boolean>;
  createSession: (token: string) => Promise<Session>;
  deleteSession: (id: string) => Promise<void>;
}

export const GITHUB_TIMEOUT_MS = 10_000;

const SESSION_COOKIE = 'session';
const COOKIE_RULES = 'Path=/; HttpOnly; Secure; SameSite=Lax';

export function reply(body: unknown, status = 200, cookie?: string): Response {
  const headers = new Headers({ 'Cache-Control': 'no-store' });
  if (cookie) headers.append('Set-Cookie', cookie);
  return Response.json(body, { status, headers });
}

export function readCookie(request: Request, name: string): string | null {
  for (const part of (request.headers.get('Cookie') ?? '').split(';')) {
    const [key, ...value] = part.trim().split('=');
    if (key === name) return value.join('=') || null;
  }
  return null;
}

export function readSessionCookie(request: Request): string | null {
  return readCookie(request, SESSION_COOKIE);
}

export function setCookie(name: string, value: string, end: string): string {
  return `${name}=${value}; ${COOKIE_RULES}; ${end}`;
}

export function clearCookie(name: string): string {
  return setCookie(name, '', 'Max-Age=0');
}

/** The two requests that change something: finish a sign-in, or sign out. */
export async function handleAuth(
  request: Request,
  deps: AuthDeps,
): Promise<Response> {
  if (request.headers.get('Origin') !== deps.appOrigin) {
    return reply({ error: 'failed' }, 403);
  }
  const { pathname } = new URL(request.url);
  if (request.method === 'POST' && pathname === '/auth/exchange') {
    return exchange(request, deps);
  }
  if (request.method === 'POST' && pathname === '/auth/logout') {
    return logout(request, deps);
  }
  return reply({ error: 'failed' }, 404);
}

async function exchange(request: Request, deps: AuthDeps): Promise<Response> {
  const body = (await request.json().catch(() => null)) as {
    code?: unknown;
    state?: unknown;
  } | null;
  const code = body?.code;
  const state = body?.state;
  if (typeof code !== 'string' || !code) return reply({ error: 'failed' }, 400);
  if (typeof state !== 'string' || !state) {
    return reply({ error: 'failed' }, 400);
  }

  let fresh: boolean;
  try {
    fresh = await deps.consumeState(state);
  } catch {
    return reply({ error: 'failed' }, 503);
  }
  if (!fresh) return reply({ error: 'failed' }, 400);

  try {
    const token = await exchangeCode(code, deps);
    const { id, login, expiresAt } = await deps.createSession(token);
    const expires = `Expires=${new Date(expiresAt).toUTCString()}`;
    return reply(
      { login, expiresAt },
      200,
      setCookie(SESSION_COOKIE, id, expires),
    );
  } catch {
    // GitHub's own words may hold details the page should not see
    return reply({ error: 'failed' }, 502);
  }
}

async function exchangeCode(code: string, deps: AuthDeps): Promise<string> {
  const response = await fetch('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: { Accept: 'application/json' },
    body: new URLSearchParams({
      client_id: deps.clientId,
      client_secret: deps.clientSecret,
      code,
    }),
    signal: AbortSignal.timeout(GITHUB_TIMEOUT_MS),
  });
  // GitHub answers a bad code with 200 and an error field instead of a token
  const { access_token: token } = (await response.json()) as {
    access_token?: unknown;
  };
  if (!response.ok || typeof token !== 'string' || !token) {
    throw new Error('GitHub gave no token');
  }
  return token;
}

async function logout(request: Request, deps: AuthDeps): Promise<Response> {
  const id = readSessionCookie(request);
  const cookie = clearCookie(SESSION_COOKIE);
  try {
    if (id) await deps.deleteSession(id);
  } catch {
    // This browser is signed out either way, but GitHub still knows the token
    return reply({ error: 'failed' }, 502, cookie);
  }
  return reply({ ok: true }, 200, cookie);
}
