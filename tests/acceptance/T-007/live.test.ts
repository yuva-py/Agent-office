import { afterEach, describe, expect, it, vi } from 'vitest';
import base from '../../../src/source/__fixtures__/base.json';
import { createGitHubSource } from '../../../src/source/github';
import { deriveOfficeView } from '../../../src/state/view';

// Builder: send the chosen repository's reads through the same-origin
// Worker with the session cookie. Keep fetch injectable for offline tests.
const origin = 'https://office.example';
const config = {
  owner: 'mira', repo: 'office', mailboxBranch: 'office/mailbox',
  expectedChecks: ['Unit tests', 'Acceptance tests'],
};
const prefix = '/auth/repos/mira/office';
const fixtures: Record<string, { body: unknown }> = base;
type Failure = number | 'offline';

// Exercise the real picker and Live controls without starting Phaser.
vi.mock('../../../src/room/createOfficeGame', () => ({
  createOfficeRoom: () => ({ updateView: vi.fn(), setSelectedDesk: vi.fn() }),
}));
vi.mock('../../../src/ui/officePanel', () => ({
  renderDetailPanel: vi.fn(), renderStationButtons: vi.fn(), renderTextView: vi.fn(),
}));

afterEach(() => vi.unstubAllGlobals());

function setup() {
  const calls: Request[] = [];
  let failure: Failure | undefined;
  const browserFetch: typeof fetch = async (input, init) => {
    const request = new Request(input instanceof Request ? input : new URL(input, origin), init);
    calls.push(request);
    const url = new URL(request.url);
    // A public GitHub read would still succeed. It must never be tried.
    if (failure && url.origin === origin) {
      if (failure === 'offline') throw new TypeError('Worker offline');
      return Response.json({ error: 'failed' }, { status: failure });
    }
    const path = url.pathname.replace(/^\/(auth\/)?repos\/mira\/office/, '') + url.search;
    const hit = fixtures[path];
    if (!hit) return new Response(null, { status: 404 });
    const headers = {
      'x-ratelimit-limit': '5000', 'x-ratelimit-remaining': '4812',
      'x-ratelimit-reset': '1893456000',
    };
    return typeof hit.body === 'string'
      ? new Response(hit.body, { headers })
      : Response.json(hit.body, { headers });
  };
  vi.stubGlobal('fetch', browserFetch);
  const source = createGitHubSource(config, { fetch: browserFetch });
  return { source, calls, fail: (status: Failure) => { failure = status; } };
}

describe('T-007 — Live office reads', () => {
  it('uses the picker choice for Live instead of the repository in office.config.json', async () => {
    class Control extends EventTarget {
      value = '';
      disabled = true;
      append() {}
      replaceChildren() {}
      setAttribute() {}
      choose(value: string) {
        this.value = value;
        this.dispatchEvent(new Event('change'));
      }
    }
    const controls = new Map<string, Control>();
    const get = (id: string) => {
      if (!controls.has(id)) controls.set(id, new Control());
      return controls.get(id)!;
    };
    vi.stubGlobal('document', {
      documentElement: { dataset: {} }, getElementById: get, createElement: () => new Control(),
    });
    const reads: string[] = [];
    const browserFetch: typeof fetch = async input => {
      const url = input instanceof Request ? input.url : new URL(input, origin).href;
      if (url === origin + '/auth/repositories') {
        return Response.json({ installations: [{
          account: 'mira', manageUrl: 'https://github.com/settings/installations/12',
          repositories: ['mira/another', 'mira/office'],
        }] });
      }
      reads.push(url);
      return new Response(null, { status: 403 });
    };
    vi.stubGlobal('window', {
      matchMedia: () => new EventTarget(), setTimeout: vi.fn(),
      location: new URL(origin), fetch: browserFetch,
    });
    vi.stubGlobal('fetch', browserFetch);
    await import('../../../src/office');
    await vi.waitFor(() => expect(get('repo-select').disabled).toBe(false));
    get('repo-select').choose('mira/office');
    get('fixture-select').choose('live');
    await vi.waitFor(() => expect(reads.length).toBeGreaterThan(0));
    expect(reads[0]).toBe(origin + prefix + '/git/ref/heads/office/mailbox');
  });

  it('reads the entire snapshot through the Worker and reports the authenticated quota', async () => {
    const { source, calls } = setup();
    const view = deriveOfficeView(await source.refresh());
    expect(view.stale).toBe(false);
    expect(view.readyToInspect[0]?.taskId).toBe('T-004');
    expect(new Set(calls.map(call => call.url))).toEqual(
      new Set(Object.keys(fixtures).map(path => origin + prefix + path)),
    );
    for (const call of calls) {
      expect(call.method).toBe('GET');
      expect(call.credentials).not.toBe('omit');
      expect(call.headers.has('authorization')).toBe(false);
      expect(call.cache).toBe('no-store');
    }
    expect(source.rateLimit()).toMatchObject({ limit: 5000, remaining: 4812 });
  });

  it.each([401, 403, 429, 502, 'offline'] as const)(
    'hides the previous snapshot without an anonymous retry when the Worker is %s',
    async (status) => {
      const { source, calls, fail } = setup();
      expect((await source.refresh()).refresh.status).toBe('ok');
      calls.length = 0;
      fail(status);
      const view = deriveOfficeView(await source.refresh());
      expect(calls.map(call => call.url)).toEqual([origin + prefix + '/git/ref/heads/office/mailbox']);
      expect(view.stale).toBe(true);
      expect(view.queueUnavailable).toBe(true);
      expect(view.readyToInspect).toEqual([]);
      expect(view.desksById.builder.task).toBeNull();
    },
  );
});
