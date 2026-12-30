import { GITHUB_TIMEOUT_MS } from './auth';
import type { Session } from './auth';

interface AppCredentials {
  clientId: string;
  clientSecret: string;
}

interface SealedSession {
  token: string;
  login: string;
  expiresAt: number;
}

/** GitHub App user tokens always last 8 hours. */
export const SESSION_MS = 8 * 60 * 60 * 1000;

const IV_BYTES = 12;
export const GITHUB_HEADERS = {
  Accept: 'application/vnd.github+json',
  'User-Agent': 'agent-office',
  'X-GitHub-Api-Version': '2022-11-28',
};

/** The cookie key comes from the client secret, so there is only one secret. */
async function cookieKey(clientSecret: string): Promise<CryptoKey> {
  const text = new TextEncoder();
  const secret = await crypto.subtle.importKey(
    'raw',
    text.encode(clientSecret),
    'HKDF',
    false,
    ['deriveKey'],
  );
  return crypto.subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: new Uint8Array(),
      info: text.encode('agent-office session cookie v1'),
    },
    secret,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

function toBase64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');
}

function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text.replaceAll('-', '+').replaceAll('_', '/'));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

export async function sealSession(
  session: SealedSession,
  clientSecret: string,
): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const sealed = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    await cookieKey(clientSecret),
    new TextEncoder().encode(JSON.stringify(session)),
  );
  return toBase64Url(new Uint8Array([...iv, ...new Uint8Array(sealed)]));
}

/** Null when the cookie was changed, sealed with another key or has expired. */
export async function openSession(
  id: string | null,
  clientSecret: string,
  nowMs = Date.now(),
): Promise<SealedSession | null> {
  if (!id) return null;
  try {
    const bytes = fromBase64Url(id);
    const opened = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: bytes.slice(0, IV_BYTES) },
      await cookieKey(clientSecret),
      bytes.slice(IV_BYTES),
    );
    const session = JSON.parse(
      new TextDecoder().decode(opened),
    ) as SealedSession;
    return nowMs < session.expiresAt ? session : null;
  } catch {
    return null;
  }
}

/** Asks GitHub who signed in, then seals the token for the cookie. */
export async function createSession(
  token: string,
  app: AppCredentials,
): Promise<Session> {
  const expiresAt = Date.now() + SESSION_MS;
  const response = await fetch('https://api.github.com/user', {
    headers: { ...GITHUB_HEADERS, Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(GITHUB_TIMEOUT_MS),
  });
  const { login } = (await response.json()) as { login?: unknown };
  if (!response.ok || typeof login !== 'string' || !login) {
    throw new Error('GitHub did not say who signed in');
  }
  const id = await sealSession({ token, login, expiresAt }, app.clientSecret);
  return { id, login, expiresAt };
}

/** Cancels the token at GitHub, so a copy of the cookie is worthless too. */
export async function deleteSession(
  id: string,
  app: AppCredentials,
): Promise<void> {
  const session = await openSession(id, app.clientSecret);
  if (!session) return;
  const response = await fetch(
    `https://api.github.com/applications/${app.clientId}/token`,
    {
      method: 'DELETE',
      headers: {
        ...GITHUB_HEADERS,
        Authorization: `Basic ${btoa(`${app.clientId}:${app.clientSecret}`)}`,
      },
      body: JSON.stringify({ access_token: session.token }),
      signal: AbortSignal.timeout(GITHUB_TIMEOUT_MS),
    },
  );
  // 404: GitHub no longer knows the token, which is what we wanted
  if (!response.ok && response.status !== 404) {
    throw new Error('GitHub did not cancel the token');
  }
}
