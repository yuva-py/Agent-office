import { readSessionCookie } from './auth';
import {
  askGitHub,
  FULL_NAME,
  LookupError,
  problemFor,
  requireAccess,
} from './repositories';
import type { Problem } from './repositories';
import { openSession } from './session';

const ROUTE = /^\/auth\/repos\/([^/]+\/[^/]+)(\/.+)$/;
const BRANCH = '/git/ref/heads/';
const BLOB = /^\/git\/blobs\/[0-9a-f]{40}$/;

/** Everything the office reads besides branches, with its exact query. */
const FIXED_READS = [
  BLOB,
  /^\/git\/trees\/[0-9a-f]{40}\?recursive=1$/,
  /^\/git\/commits\/[0-9a-f]{40}$/,
  /^\/commits\/[0-9a-f]{40}\/check-runs\?per_page=100$/,
  /^\/pulls\/[1-9]\d{0,9}$/,
];

const QUOTA_HEADERS = [
  'x-ratelimit-limit',
  'x-ratelimit-remaining',
  'x-ratelimit-reset',
  'retry-after',
];

const STATUS: Record<Problem | 'not-found', number> = {
  'signed-out': 401,
  revoked: 403,
  'not-found': 404,
  limited: 429,
  failed: 502,
  'too-large': 502,
};

/** The same branch with every part checked and encoded again, or null. */
function branchPath(branch: string): string | null {
  try {
    const parts = branch.split('/').map(decodeURIComponent);
    const valid = parts.every(
      (part) => !['', '.', '..'].includes(part) && !/[/\\\x00-\x1f]/.test(part),
    );
    return valid ? BRANCH + parts.map(encodeURIComponent).join('/') : null;
  } catch {
    return null; // not valid percent-encoding
  }
}

function allowedRead(url: URL): { fullName: string; path: string } | null {
  const [, fullName, rest] = ROUTE.exec(url.pathname) ?? [];
  if (!fullName || !rest || !FULL_NAME.test(fullName)) return null;
  const read = rest + url.search;
  const path =
    rest.startsWith(BRANCH) && !url.search
      ? branchPath(rest.slice(BRANCH.length))
      : FIXED_READS.some((allowed) => allowed.test(read))
        ? read
        : null;
  return path === null ? null : { fullName, path };
}

/** Nothing of GitHub's own headers gets through except the quota. */
function answer(
  body: BodyInit | null,
  status: number,
  type: string,
  github?: Response,
): Response {
  const headers = new Headers({
    'Cache-Control': 'no-store',
    'Content-Type': `${type}; charset=utf-8`,
    // A file from a repository must never run as a page of the office
    'X-Content-Type-Options': 'nosniff',
  });
  for (const name of QUOTA_HEADERS) {
    const value = github?.headers.get(name);
    if (value) headers.set(name, value);
  }
  return new Response(body, { status, headers });
}

function refuse(problem: keyof typeof STATUS, github?: Response): Response {
  const body = JSON.stringify({ error: problem });
  return answer(body, STATUS[problem], 'application/json', github);
}

/** One read the office needs, after a fresh check that it is still allowed. */
export async function readForOffice(
  request: Request,
  clientSecret: string,
): Promise<Response> {
  const read = allowedRead(new URL(request.url));
  if (!read) return refuse('not-found');
  try {
    const session = await openSession(readSessionCookie(request), clientSecret);
    if (!session) return refuse('signed-out');
    await requireAccess(read.fullName, session.token);

    const isBlob = BLOB.test(read.path);
    const response = await askGitHub(
      `/repos/${read.fullName}${read.path}`,
      session.token,
      isBlob ? 'application/vnd.github.raw+json' : undefined,
    );
    if (response.ok) {
      const type = isBlob ? 'text/plain' : 'application/json';
      return answer(response.body, 200, type, response);
    }
    // Access was just confirmed, so here a 404 only means "no such branch"
    const problem =
      response.status === 404 ? 'not-found' : await problemFor(response);
    return refuse(problem, response);
  } catch (error) {
    return error instanceof LookupError
      ? refuse(error.problem, error.response)
      : refuse('failed');
  }
}
