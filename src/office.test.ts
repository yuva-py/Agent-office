import { afterEach, describe, expect, it, vi } from 'vitest';
import base from './source/__fixtures__/base.json';

// The real page logic and the real Live reads, without drawing anything
vi.mock('./room/createOfficeGame', () => ({
  createOfficeRoom: () => ({ updateView() {}, setSelectedDesk() {}, setReducedMotion() {} }),
}));
vi.mock('./ui/officePanel', () => ({
  renderDetailPanel() {}, renderStationButtons() {}, renderTextView() {},
}));
vi.mock('./replay/replay', () => ({
  mountReplay: () => ({ setReducedMotion() {}, destroy() {} }),
}));

const fixtures: Record<string, { body: unknown }> = base;
const REF = '/git/ref/heads/office/mailbox';

class Control extends EventTarget {
  value = '';
  disabled = true;
  hidden = false;
  textContent = '';
  dataset: Record<string, string> = {};
  append() {}
  replaceChildren() {}
  setAttribute() {}
  focus() {}
  choose(value: string) {
    this.value = value;
    this.dispatchEvent(new Event('change'));
  }
  click() {
    this.dispatchEvent(new Event('click'));
  }
}

/** Long enough for a whole refresh, because these answers take no time. */
async function settle(): Promise<void> {
  for (let i = 0; i < 200; i++) await new Promise((done) => setImmediate(done));
}

/** The signed-in office. While a path is held, its answers wait for release(). */
async function openOffice() {
  const controls = new Map<string, Control>();
  const get = (id: string) => {
    if (!controls.has(id)) controls.set(id, new Control());
    return controls.get(id)!;
  };
  const reads: string[] = [];
  const waiting: (() => void)[] = [];
  let heldPath: string | null = null;
  const fakeFetch = async (input: unknown) => {
    const path = String(input);
    if (path === '/auth/repositories') {
      return Response.json({
        installations: [{
          account: 'mira', manageUrl: 'https://github.com/settings/installations/12',
          repositories: ['mira/office', 'mira/tools'],
        }],
      });
    }
    reads.push(path);
    const [, rest] = /^\/auth\/repos\/mira\/\w+(.*)$/.exec(path)!;
    // Goes on even when it was cancelled, as the worst network would
    if (rest === heldPath) await new Promise<void>((done) => waiting.push(done));
    const hit = fixtures[rest!];
    if (!hit) return new Response(null, { status: 404 });
    return typeof hit.body === 'string' ? new Response(hit.body) : Response.json(hit.body);
  };
  vi.stubGlobal('document', {
    documentElement: { dataset: {} }, getElementById: get, createElement: () => new Control(),
  });
  vi.stubGlobal('window', { matchMedia: () => new EventTarget(), setTimeout() {} });
  vi.stubGlobal('fetch', fakeFetch);
  vi.resetModules();
  await import('./office');
  await vi.waitFor(() => expect(get('repo-select').disabled).toBe(false));
  get('repo-select').choose('mira/office');
  return {
    get,
    reads,
    hold: (path: string | null) => { heldPath = path; },
    release: () => { for (const answer of waiting.splice(0)) answer(); },
    status: () => get('refresh-meta').textContent,
  };
}

type Office = Awaited<ReturnType<typeof openOffice>>;
const WAYS: [string, (office: Office) => void][] = [
  ['button', ({ get }) => get('replay-open').click()],
  ['selector', ({ get }) => get('fixture-select').choose('replay')],
];

afterEach(() => vi.unstubAllGlobals());

describe.each(WAYS)('the replay, opened with the %s during a Live read', (_, openReplay) => {
  it('starts no further read, whenever the open answer arrives', async () => {
    const office = await openOffice();
    office.hold(REF);
    office.get('fixture-select').choose('live');
    expect(office.reads).toEqual([`/auth/repos/mira/office${REF}`]);

    openReplay(office);
    const atTransition = [...office.reads];
    await settle();
    office.release();
    await settle();
    expect(office.reads).toEqual(atTransition);
    expect(office.status()).toBe('Simulated replay');
  });

  it('starts no further read in the middle of a later refresh', async () => {
    const office = await openOffice();
    office.get('fixture-select').choose('live');
    await vi.waitFor(() => expect(office.status()).toMatch(/^Live · Verified/));
    office.hold('/pulls/18');
    office.reads.length = 0;
    office.get('refresh-button').click();
    await vi.waitFor(() => expect(office.reads).toContain('/auth/repos/mira/office/pulls/18'));

    openReplay(office);
    const atTransition = [...office.reads];
    office.release();
    await settle();
    expect(office.reads).toEqual(atTransition);
  });

  it('loads Live anew on a quick return, and the old answer changes nothing', async () => {
    const office = await openOffice();
    office.hold(REF);
    office.get('fixture-select').choose('live');
    openReplay(office);
    office.hold(null);
    office.get('replay-close').click();
    expect(office.get('fixture-select').value).toBe('live');
    await vi.waitFor(() => expect(office.status()).toMatch(/^Live · Verified/));
    expect(office.get('refresh-button').textContent).toBe('Refresh');

    const shown = office.status();
    const done = office.reads.length;
    office.release();
    await settle();
    expect(office.status()).toBe(shown);
    expect(office.reads).toHaveLength(done);
  });
});
