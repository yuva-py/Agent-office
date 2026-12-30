import { GITHUB_TIMEOUT_MS, readSessionCookie, reply } from './auth';
import { GITHUB_HEADERS, openSession } from './session';

/** A Worker on Cloudflare's free plan may send this many per request. */
export const MAX_GITHUB_REQUESTS = 50;

interface Installation {
  account: string;
  manageUrl: string;
  repositories: string[];
  suspended?: true;
}

interface GitHubInstallation {
  id: number;
  account: { login?: string; slug?: string } | null; // enterprises have a slug
  html_url: string;
  suspended_at?: string | null;
}

const ANSWERS = {
  'signed-out': [{ error: 'signed-out' }, 401],
  revoked: [{ error: 'revoked' }, 403],
  failed: [{ error: 'failed' }, 502],
  limited: [{ error: 'failed' }, 502],
  'too-large': [{ error: 'failed', reason: 'too-large' }, 502],
} as const;

export type Problem = keyof typeof ANSWERS;

export class LookupError extends Error {
  constructor(
    readonly problem: Problem,
    /** GitHub's answer, when there was one. Only its quota may be passed on. */
    readonly response?: Response,
  ) {
    super(problem);
  }
}

export async function problemFor(response: Response): Promise<Problem> {
  const { status, headers } = response;
  if (status === 401) return 'signed-out';
  if (status === 404) return 'revoked';
  if (status === 429) return 'limited';
  if (status !== 403) return 'failed';
  // GitHub uses 403 both for lost access and for its rate limits
  const limited =
    headers.get('x-ratelimit-remaining') === '0' ||
    headers.has('retry-after') ||
    /rate limit/i.test(await response.text());
  return limited ? 'limited' : 'revoked';
}

/** One read as the signed-in user. */
export function askGitHub(
  path: string,
  token: string,
  accept = GITHUB_HEADERS.Accept,
): Promise<Response> {
  return fetch(`https://api.github.com${path}`, {
    headers: {
      ...GITHUB_HEADERS,
      Accept: accept,
      Authorization: `Bearer ${token}`,
    },
    // A redirect would cost a request and could carry the token away
    redirect: 'manual',
    signal: AbortSignal.timeout(GITHUB_TIMEOUT_MS),
  });
}

// Owners have no dots. A name may, but "." and ".." would change a later URL.
export const FULL_NAME = /^[\w-]+\/(?!\.{1,2}$)[\w.-]+$/;

/**
 * Reads whole lists as one user, within one shared request budget. A list
 * counts as whole only when every page reports the same total and exactly that
 * many different rows arrived. `keyOf` gives null for a row that is not valid.
 */
function createReader(token: string, maxRequests: number) {
  let sent = 0;
  return async function readAll<Row>(
    path: string,
    field: string,
    keyOf: (row: Row) => string | number | null,
  ): Promise<Row[]> {
    const rows = new Map<string | number, Row>();
    let total: unknown;
    for (let page = 1; ; page += 1) {
      if (sent >= maxRequests) throw new LookupError('too-large');
      sent += 1;
      const response = await askGitHub(
        `${path}?per_page=100&page=${page}`,
        token,
      );
      if (!response.ok) {
        throw new LookupError(await problemFor(response), response);
      }
      const body = (await response.json()) as Record<string, unknown>;
      const batch = body[field];
      if (page === 1) total = body.total_count;
      if (!Array.isArray(batch) || body.total_count !== total) {
        throw new LookupError('failed');
      }
      for (const row of batch as Row[]) {
        const key = keyOf(row);
        if (key === null || rows.has(key)) throw new LookupError('failed');
        rows.set(key, row);
      }
      // Only the fact that a next page exists is used, never the header's URL
      if (!/rel="next"/.test(response.headers.get('Link') ?? '')) {
        if (rows.size !== total) throw new LookupError('failed');
        return [...rows.values()];
      }
    }
  };
}

type Reader = ReturnType<typeof createReader>;

const accountOf = ({ account }: GitHubInstallation) =>
  account?.login ?? account?.slug;

function readInstallations(readAll: Reader): Promise<GitHubInstallation[]> {
  return readAll<GitHubInstallation>(
    '/user/installations',
    'installations',
    ({ id }) => (Number.isInteger(id) ? id : null),
  );
}

async function readNames(readAll: Reader, id: number): Promise<string[]> {
  const repositories = await readAll<{ full_name: string }>(
    `/user/installations/${id}/repositories`,
    'repositories',
    ({ full_name: name }) =>
      typeof name === 'string' && FULL_NAME.test(name) ? name : null,
  );
  return repositories.map((repository) => repository.full_name);
}

async function readEverything(token: string): Promise<Installation[]> {
  const readAll = createReader(token, MAX_GITHUB_REQUESTS);
  const installations = await readInstallations(readAll);
  return Promise.all(
    installations.map(async (installation) => {
      const account = accountOf(installation);
      const manageUrl = installation.html_url;
      if (!account || !manageUrl.startsWith('https://github.com/')) {
        throw new LookupError('failed');
      }
      // GitHub refuses reads here, which must not block the other accounts
      if (installation.suspended_at) {
        return { account, manageUrl, repositories: [], suspended: true };
      }
      const repositories = await readNames(readAll, installation.id);
      return { account, manageUrl, repositories };
    }),
  );
}

/**
 * Asks GitHub again whether the user and the app can both read `fullName`, and
 * throws when they cannot or when the answer is not complete. An installation
 * holds only its own account's repositories, so one list is enough.
 */
export async function requireAccess(
  fullName: string,
  token: string,
): Promise<void> {
  // One request is left for the read that follows
  const readAll = createReader(token, MAX_GITHUB_REQUESTS - 1);
  const owner = fullName.split('/')[0];
  const installation = (await readInstallations(readAll)).find(
    (candidate) => accountOf(candidate) === owner,
  );
  if (!installation || installation.suspended_at) {
    throw new LookupError('revoked');
  }
  if (!(await readNames(readAll, installation.id)).includes(fullName)) {
    throw new LookupError('revoked');
  }
}

/** The repositories both the user and the app can read: all of them or none. */
export async function listRepositories(
  request: Request,
  clientSecret: string,
): Promise<Response> {
  try {
    const session = await openSession(readSessionCookie(request), clientSecret);
    if (!session) throw new LookupError('signed-out');
    return reply({ installations: await readEverything(session.token) });
  } catch (error) {
    // GitHub's own words may hold details the page should not see
    const problem = error instanceof LookupError ? error.problem : 'failed';
    const [body, status] = ANSWERS[problem];
    return reply(body, status);
  }
}
