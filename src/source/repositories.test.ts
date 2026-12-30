import { describe, expect, it, vi } from 'vitest';
import type { RepoPickerView } from '../state/repoPicker';
import { createRepoSource } from './repositories';

const listing = (...repositories: string[]) =>
  Response.json({
    installations: [
      {
        account: 'mira',
        manageUrl: 'https://github.com/settings/installations/1',
        repositories,
      },
    ],
  });

function setup() {
  const views: (RepoPickerView | null)[] = [];
  const answers: ((answer: Response | Promise<Response>) => void)[] = [];
  const doFetch = vi.fn(
    (_url: RequestInfo | URL, _init?: RequestInit) =>
      new Promise<Response>((resolve) => answers.push(resolve)),
  );
  const source = createRepoSource('test-office', (v) => views.push(v), doFetch);
  return { source, views, answers, doFetch, last: () => views.at(-1) };
}

describe('createRepoSource', () => {
  it('drops the old list during a check and keeps a choice that is still listed', async () => {
    const { source, answers, last } = setup();
    const first = source.check();
    answers[0]!(listing('mira/office', 'mira/tools'));
    await first;
    source.choose('mira/tools');
    expect(last()?.selected).toBe('mira/tools');

    const second = source.check();
    expect(last()).toBeNull();
    answers[1]!(listing('mira/tools'));
    await second;
    expect(last()).toMatchObject({
      options: ['mira/tools'],
      selected: 'mira/tools',
    });
  });

  it('ignores an answer from an older check', async () => {
    const { source, views, answers, last } = setup();
    const older = source.check();
    const newer = source.check();
    answers[1]!(listing('mira/new'));
    await newer;
    const shown = views.length;
    answers[0]!(listing('mira/old'));
    await older;
    expect(views).toHaveLength(shown);
    expect(last()?.options).toEqual(['mira/new']);
  });

  it('forgets the choice after a failed check', async () => {
    const { source, answers, last } = setup();
    for (const answer of [
      listing('mira/office'),
      Response.json({ error: 'failed' }, { status: 502 }),
      listing('mira/office'),
    ]) {
      const check = source.check();
      answers.at(-1)!(answer);
      await check;
      if (answers.length === 1) source.choose('mira/office');
    }
    expect(last()).toMatchObject({ status: 'ready', selected: null });
  });

  it('refuses a repository that is not listed', async () => {
    const { source, answers, last } = setup();
    source.choose('mira/early');
    const check = source.check();
    answers[0]!(listing('mira/office', 'mira/early'));
    await check;
    expect(last()?.selected).toBeNull();
    source.choose('studio/secret');
    expect(last()?.selected).toBeNull();
  });

  it('keeps the choice in memory and sends it nowhere', async () => {
    const { source, answers, doFetch } = setup();
    const check = source.check();
    answers[0]!(listing('mira/office'));
    await check;
    source.choose('mira/office');
    expect(doFetch.mock.calls).toEqual([['/auth/repositories']]);
    // A new page starts without a choice
    const fresh = setup();
    const again = fresh.source.check();
    fresh.answers[0]!(listing('mira/office'));
    await again;
    expect(fresh.last()?.selected).toBeNull();
  });

  const signedOut = { error: 'signed-out' };
  it.each([
    ['ended session', async () => Response.json(signedOut, { status: 401 }), 'signed-out'],
    ['unknown error', async () => Response.json({ error: 'x' }, { status: 500 }), 'failed'],
    ['page instead of JSON', async () => new Response('<!doctype html>'), 'failed'],
    ['empty answer', async () => Response.json(null), 'failed'],
    ['lost network', () => Promise.reject(new TypeError('offline')), 'failed'],
  ])('gives the page a status after: %s', async (_name, doFetch, status) => {
    const views: (RepoPickerView | null)[] = [];
    await createRepoSource('a', (v) => views.push(v), doFetch).check();
    expect(views.at(-1)?.status).toBe(status);
  });
});
