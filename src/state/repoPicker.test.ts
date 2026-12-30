import { describe, expect, it } from 'vitest';
import { deriveRepoPicker } from './repoPicker';
import type { Installation } from './repoPicker';

const usable: Installation = {
  account: 'mira',
  manageUrl: 'https://github.com/settings/installations/1',
  repositories: ['mira/office'],
};
const suspended: Installation = {
  account: 'studio',
  manageUrl: 'https://github.com/organizations/studio/settings/installations/2',
  repositories: [],
  suspended: true,
};
const installUrl = 'https://github.com/apps/test-office/installations/new';

describe('deriveRepoPicker', () => {
  it('explains a suspended installation and keeps the others usable', () => {
    const view = deriveRepoPicker(
      { installations: [usable, suspended] },
      'mira/office',
      'test-office',
    );
    expect(view).toMatchObject({
      status: 'ready',
      options: ['mira/office'],
      selected: 'mira/office',
      message: expect.stringMatching(/suspended for studio\./),
    });
    expect(view.links).toContainEqual({
      label: 'Manage access for studio (suspended)',
      url: suspended.manageUrl,
    });
  });

  it('blames the suspension, not the repository access, when it is the only cause', () => {
    const view = deriveRepoPicker(
      { installations: [suspended] },
      null,
      'test-office',
    );
    expect(view.status).toBe('empty');
    expect(view.message).toMatch(/suspended for studio/);
    expect(view.message).not.toMatch(/Adjust/);
    expect(view.manageUrls).toEqual([suspended.manageUrl]);
  });

  it('explains the request limit and shows no partial list', () => {
    const view = deriveRepoPicker(
      { error: 'failed', reason: 'too-large' },
      'mira/office',
      'test-office',
    );
    expect(view).toMatchObject({ status: 'failed', options: [], selected: null });
    expect(view.message).toMatch(/50 GitHub requests.*No partial list/);
    expect(view.links.map(({ url }) => url)).toEqual([installUrl]);
  });

  it('says that the choice is temporary and what Live still reads', () => {
    const { message } = deriveRepoPicker(
      { installations: [usable] },
      null,
      'test-office',
    );
    expect(message).toMatch(/until this page closes/);
    expect(message).toMatch(/Live still reads .*office\.config\.json until T-007/);
  });

  it.each([
    ['signed-out', ['/auth/login']],
    ['revoked', [installUrl]],
    ['failed', []],
  ] as const)('links to the way out of %s', (error, urls) => {
    const { links } = deriveRepoPicker({ error }, null, 'test-office');
    expect(links.map(({ url }) => url)).toEqual(urls);
  });
});
