import { describe, expect, it } from 'vitest';
import { deriveOfficeView } from '../state/view';
import base from './__fixtures__/base.json';
import { createLive } from './live';

const CONFIG = { mailboxBranch: 'office/mailbox', expectedChecks: ['Unit tests'] };
const fixtures: Record<string, { body: unknown }> = base;

/** Answers like the Worker. Reads of a held repository wait for release(). */
function setup() {
  const reads: string[] = [];
  const held = new Map<string, Promise<void>>();
  const live = createLive(CONFIG, {
    fetch: async (input) => {
      const [, repo, path] = /^\/auth\/repos\/([^/]+\/[^/]+)(.*)$/.exec(
        String(input),
      )!;
      reads.push(repo!);
      await held.get(repo!);
      const hit = fixtures[path!];
      if (!hit) return new Response(null, { status: 404 });
      return typeof hit.body === 'string'
        ? new Response(hit.body)
        : Response.json(hit.body);
    },
  });
  const hold = (repo: string) => {
    let release = () => {};
    held.set(repo, new Promise((resolve) => (release = resolve)));
    return () => release();
  };
  return { live, reads, hold };
}

describe('createLive', () => {
  it('asks for a repository and reads nothing until one is chosen', async () => {
    const { live, reads } = setup();
    expect(await live.refresh()).toBe(false);
    expect(live.hasRepository()).toBe(false);
    const view = deriveOfficeView(live.current());
    expect(view.refreshError).toMatch(/Choose a repository/);
    expect(view.readyToInspect).toEqual([]);
    expect(reads).toEqual([]);
  });

  it('starts empty after a switch and reads only the new repository', async () => {
    const { live, reads } = setup();
    live.choose('mira/office');
    expect(await live.refresh()).toBe(true);
    expect(live.current().tasks).toHaveLength(1);

    expect(live.choose('studio/office')).toBe(true);
    expect(live.wasRequested()).toBe(false);
    expect(live.current()).toMatchObject({ repo: 'studio/office', tasks: [] });
    reads.length = 0;
    await live.refresh();
    expect(new Set(reads)).toEqual(new Set(['studio/office']));
  });

  it('keeps what it read when the same repository is chosen again', async () => {
    const { live } = setup();
    live.choose('mira/office');
    await live.refresh();
    expect(live.choose('mira/office')).toBe(false);
    expect(live.current().tasks).toHaveLength(1);
  });

  it('ignores a late answer for the previous repository', async () => {
    const { live, hold } = setup();
    const releaseOld = hold('mira/office');
    const releaseNew = hold('studio/office');
    live.choose('mira/office');
    const old = live.refresh();
    live.choose('studio/office');
    const fresh = live.refresh();

    releaseOld();
    expect(await old).toBe(false);
    expect(live.isRefreshing()).toBe(true);
    expect(live.current()).toMatchObject({ repo: 'studio/office', tasks: [] });

    releaseNew();
    expect(await fresh).toBe(true);
    expect(live.isRefreshing()).toBe(false);
  });

  it('can be cancelled, and then counts as never read', async () => {
    const { live, reads, hold } = setup();
    const release = hold('mira/office');
    live.choose('mira/office');
    const old = live.refresh();
    live.cancel();
    expect(live.isRefreshing()).toBe(false);
    expect(live.wasRequested()).toBe(false);

    // The next refresh starts before the old answer arrives, and is not ended by it
    const fresh = live.refresh();
    expect(reads).toHaveLength(2);
    release();
    expect(await old).toBe(false);
    expect(live.isRefreshing()).toBe(true);
    expect(await fresh).toBe(true);
    expect(live.isRefreshing()).toBe(false);
    expect(live.current().tasks).toHaveLength(1);
  });

  it('keeps a finished read when there is nothing to cancel', async () => {
    const { live } = setup();
    live.choose('mira/office');
    await live.refresh();
    live.cancel();
    expect(live.wasRequested()).toBe(true);
    expect(live.current().tasks).toHaveLength(1);
  });

  it('reads no more of the previous repository after a switch', async () => {
    const { live, reads, hold } = setup();
    const release = hold('mira/office');
    live.choose('mira/office');
    const old = live.refresh();
    live.choose('studio/office');
    reads.length = 0;
    release();
    await old;
    expect(reads).toEqual([]);
  });

  it('drops everything when the choice is lost during a read', async () => {
    const { live, hold } = setup();
    const release = hold('mira/office');
    live.choose('mira/office');
    const read = live.refresh();
    live.choose(null);
    release();
    expect(await read).toBe(false);
    expect(live.current().tasks).toEqual([]);
    expect(live.isRefreshing()).toBe(false);
  });

  it('refuses a list of trusted checks that it cannot read, instead of using another', () => {
    for (const change of [
      { expectedChecks: [] },
      { expectedChecks: [{ name: 'build', appId: '77' }] },
      { repositories: { 'mira/office': { expectedChecks: [{ name: 'build' }] } } },
      { repositories: { 'mira/office': {} } },
    ]) {
      expect(() => createLive({ ...CONFIG, ...change } as never)).toThrow(/cannot be used/);
    }
  });

  it('judges a repository by its own list, however its name is written', async () => {
    const rule = { name: 'build', appId: 77 };
    const live = createLive({ ...CONFIG, repositories: { 'Mira/Office': { expectedChecks: [rule] } } });
    live.choose('mira/office');
    expect(live.current().requiredChecks).toEqual([rule]);
    live.choose('mira/other');
    expect(live.current().requiredChecks).toEqual([{ name: 'Unit tests', appId: 15368 }]);
  });
});
