import { DurableObject } from 'cloudflare:workers';
import {
  clearCookie,
  handleAuth,
  readCookie,
  readSessionCookie,
  reply,
  setCookie,
} from './auth';
import type { AuthDeps } from './auth';
import { readForOffice } from './reads';
import { listRepositories } from './repositories';
import { createSession, deleteSession, openSession } from './session';

const STATE_COOKIE = '__Host-oauth-state';
const STATE_SECONDS = 10 * 60;

/** Holds one sign-in state. Each state has its own object, named after it. */
export class OneTimeState extends DurableObject<Env> {
  async issue(expiresAt: number): Promise<void> {
    this.ctx.storage.kv.put('expiresAt', expiresAt);
    await this.ctx.storage.setAlarm(expiresAt);
  }

  /** No await in here: nothing else can run between the read and the delete. */
  consume(): boolean {
    const expiresAt = this.ctx.storage.kv.get<number>('expiresAt');
    if (expiresAt === undefined) return false;
    this.ctx.storage.kv.delete('expiresAt');
    return Date.now() < expiresAt;
  }

  override async alarm(): Promise<void> {
    await this.ctx.storage.deleteAll();
  }
}

async function startLogin(origin: string, env: Env): Promise<Response> {
  const state = crypto.randomUUID();
  await env.STATES.getByName(state).issue(Date.now() + STATE_SECONDS * 1000);
  const github = new URL('https://github.com/login/oauth/authorize');
  github.search = new URLSearchParams({
    client_id: env.GITHUB_CLIENT_ID,
    redirect_uri: `${origin}/auth/callback`,
    state,
  }).toString();
  return new Response(null, {
    status: 302,
    headers: {
      Location: github.href,
      'Cache-Control': 'no-store',
      'Set-Cookie': setCookie(STATE_COOKIE, state, `Max-Age=${STATE_SECONDS}`),
    },
  });
}

async function currentSession(request: Request, env: Env): Promise<Response> {
  const session = await openSession(
    readSessionCookie(request),
    env.GITHUB_CLIENT_SECRET,
  );
  return reply(
    session && { login: session.login, expiresAt: session.expiresAt },
  );
}

export default {
  async fetch(request, env): Promise<Response> {
    const { origin, pathname } = new URL(request.url);
    if (request.method === 'GET') {
      if (pathname === '/auth/login') return startLogin(origin, env);
      if (pathname === '/auth/session') return currentSession(request, env);
      if (pathname === '/auth/repositories') {
        return listRepositories(request, env.GITHUB_CLIENT_SECRET);
      }
      if (pathname.startsWith('/auth/repos/')) {
        return readForOffice(request, env.GITHUB_CLIENT_SECRET);
      }
      return reply({ error: 'failed' }, 404);
    }

    const app = {
      clientId: env.GITHUB_CLIENT_ID,
      clientSecret: env.GITHUB_CLIENT_SECRET,
    };
    const deps: AuthDeps = {
      ...app,
      appOrigin: origin,
      // The cookie ties the state to the browser that started the sign-in
      consumeState: async (state) =>
        readCookie(request, STATE_COOKIE) === state &&
        (await env.STATES.getByName(state).consume()),
      createSession: (token) => createSession(token, app),
      deleteSession: (id) => deleteSession(id, app),
    };
    const response = await handleAuth(request, deps);
    // Another site must not be able to spoil a sign-in that is under way
    if (pathname === '/auth/exchange' && response.status !== 403) {
      response.headers.append('Set-Cookie', clearCookie(STATE_COOKIE));
    }
    return response;
  },
} satisfies ExportedHandler<Env>;
