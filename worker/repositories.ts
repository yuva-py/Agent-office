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
  'too-large': [{ error: 'failed', reason: 'too-large' }, 502],
} as const;

type Problem = keyof typeof ANSWERS;

class LookupError extends Error {
  constructor(readonly problem: Problem) {
    super(problem);
  }
}

async function problemFor(response: Response): Promise<Problem> {
  const { status, headers } = response;
  if (status === 401) return 'signed-out';
  if (status === 404) return 'revoked';
  if (status !== 403) return 'failed';
  // GitHub uses 403 both for lost access and for its rate limits
  const limited =
    headers.get('x-ratelimit-remaining') === '0' ||
    headers.has('retry-after') ||
    /rate limit/i.test(await response.text());
  return limited ? 'failed' : 'revoked';
}

// Owners have no dots. A name may, but "." and ".." would change a later URL.
const FULL_NAME = /^[\w-]+\/(?!\.{1,2}$)[\w.-]+$/;

/**
 * Reads whole lists as one user, within one shared request budget. A list
 * counts as whole only when every page reports the same total and exactly that
 * many different rows arrived. `keyOf` gives null for a row that is not valid.
 */
function createReader(token: string) {
  let sent = 0;
  return async function readAll<Row>(
    path: string,
    field: string,
    keyOf: (row: Row) => string | number | null,
  ): Promise<Row[]> {
    const rows = new Map<string | number, Row>();
    let total: unknown;
    for (let page = 1; ; page += 1) {
      if (sent >= MAX_GITHUB_REQUESTS) throw new LookupError('too-large');
      sent += 1;
      const response = await fetch(
        `https://api.github.com${path}?per_page=100&page=${page}`,
        {
          headers: { ...GITHUB_HEADERS, Authorization: `Bearer ${token}` },
          // A redirect would cost a request and could carry the token away
          redirect: 'manual',
          signal: AbortSignal.timeout(GITHUB_TIMEOUT_MS),
        },
      );
      if (!response.ok) throw new LookupError(await problemFor(response));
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

async function readInstallations(token: string): Promise<Installation[]> {
  const readAll = createReader(token);
  const installations = await readAll<GitHubInstallation>(
    '/user/installations',
    'installations',
    ({ id }) => (Number.isInteger(id) ? id : null),
  );
  return Promise.all(
    installations.map(async (installation) => {
      const account = installation.account?.login ?? installation.account?.slug;
      const manageUrl = installation.html_url;
      if (!account || !manageUrl.startsWith('https://github.com/')) {
        throw new LookupError('failed');
      }
      // GitHub refuses reads here, which must not block the other accounts
      if (installation.suspended_at) {
        return { account, manageUrl, repositories: [], suspended: true };
      }
      const repositories = await readAll<{ full_name: string }>(
        `/user/installations/${installation.id}/repositories`,
        'repositories',
        ({ full_name: name }) =>
          typeof name === 'string' && FULL_NAME.test(name) ? name : null,
      );
      return {
        account,
        manageUrl,
        repositories: repositories.map((repository) => repository.full_name),
      };
    }),
  );
}

/** The repositories both the user and the app can read: all of them or none. */
export async function listRepositories(
  request: Request,
  clientSecret: string,
): Promise<Response> {
  try {
    const session = await openSession(readSessionCookie(request), clientSecret);
    if (!session) throw new LookupError('signed-out');
    return reply({ installations: await readInstallations(session.token) });
  } catch (error) {
    // GitHub's own words may hold details the page should not see
    const problem = error instanceof LookupError ? error.problem : 'failed';
    const [body, status] = ANSWERS[problem];
    return reply(body, status);
  }
}
