const QUOTA = ['x-ratelimit-limit', 'x-ratelimit-remaining', 'x-ratelimit-reset', 'retry-after'];

/**
 * Stands in for the office's Worker, so `createGitHubSource` can be used as it is.
 * It can only read. Without a token GitHub allows 60 reads an hour, about one look.
 */
export function readOnlyGitHub(
  token: string | undefined,
  doFetch: typeof fetch = fetch,
): typeof fetch {
  return async (input, init) => {
    const path = String(input).replace(/^\/auth\/repos\//, '');
    const accept = new Headers(init?.headers).get('accept');
    const response = await doFetch(`https://api.github.com/repos/${path}`, {
      method: 'GET',
      headers: {
        Accept: accept ?? 'application/vnd.github+json',
        'User-Agent': 'agent-office-runner',
        'X-GitHub-Api-Version': '2022-11-28',
        ...(token && { Authorization: `Bearer ${token}` }),
      },
      cache: 'no-store',
      redirect: 'error',
      signal: init?.signal,
    });
    const headers = new Headers();
    for (const name of QUOTA) {
      const value = response.headers.get(name);
      if (value) headers.set(name, value);
    }
    const body = await response.text();
    // GitHub also answers 403 for a used-up quota, which is not lost access
    const limited =
      response.status === 403 &&
      (headers.get('x-ratelimit-remaining') === '0' ||
        headers.has('retry-after') ||
        /rate limit/i.test(body));
    return new Response(response.ok ? body : null, {
      status: limited ? 429 : response.status,
      headers,
    });
  };
}
