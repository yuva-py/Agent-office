/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest';

// Builder: export deriveRepoPicker(result, selectedFullName, appSlug) from
// src/state/repoPicker.ts. A glob keeps the tests collectible before it exists.
type Installation = { account: string; manageUrl: string; repositories: string[] };
type Result = { installations: Installation[] } | { error: 'signed-out' | 'revoked' | 'failed' };
type Derive = (result: Result, selected: string | null, appSlug: string) => {
  status: 'install' | 'empty' | 'ready' | 'signed-out' | 'revoked' | 'failed';
  message: string;
  options: string[];
  selected: string | null;
  installUrl: string;
  manageUrls: string[];
};
const [derive] = Object.values(import.meta.glob<Derive>('/src/state/repoPicker.ts', {
  eager: true, import: 'deriveRepoPicker',
}));

function picker(result: Result, selected: string | null = null) {
  expect(derive, 'src/state/repoPicker.ts must export deriveRepoPicker').toBeTypeOf('function');
  return derive!(result, selected, 'test-office');
}

const personal = {
  account: 'mira', manageUrl: 'https://github.com/settings/installations/12',
  repositories: ['mira/office'],
};
const team = {
  account: 'studio', manageUrl: 'https://github.com/organizations/studio/settings/installations/34',
  repositories: ['studio/office', 'studio/tools'],
};
const noSelection = { options: [], selected: null };

describe('T-006 — repository picker', () => {
  it('explains how to install the read-only app when there is no installation', () => {
    const view = picker({ installations: [] });
    expect(view).toMatchObject({
      ...noSelection, status: 'install',
      installUrl: 'https://github.com/apps/test-office/installations/new',
    });
    expect(view.message).toMatch(/install/i);
    expect(view.message).toMatch(/read[ -]only/i);
  });

  it('points users to GitHub settings when no repositories are accessible', () => {
    const view = picker({ installations: [{ ...team, repositories: [] }] });
    expect(view).toMatchObject({
      ...noSelection, status: 'empty', manageUrls: [team.manageUrl],
    });
    expect(view.message).toMatch(/select|add|grant|adjust|manage|configure|request/i);
    expect(view.message).toMatch(/repo|access/i);
  });

  it('offers only listed full names, keeps the chosen owner and exposes both settings links', () => {
    const result = { installations: [personal, team] };
    const view = picker(result, 'studio/office');
    expect(view.status).toBe('ready');
    expect([...view.options].sort()).toEqual(['mira/office', 'studio/office', 'studio/tools']);
    expect(view.selected).toBe('studio/office');
    expect(view.manageUrls).toEqual(expect.arrayContaining([personal.manageUrl, team.manageUrl]));
    expect(picker(result, 'studio/unlisted').selected).toBeNull();
  });

  it('drops a previously selected repository when it is no longer listed', () => {
    const view = picker({ installations: [personal] }, 'studio/office');
    expect(view).toMatchObject({ status: 'ready', options: ['mira/office'], selected: null });
  });

  it.each([
    ['signed-out', /sign[ -]?in|log[ -]?in/i],
    ['revoked', /access|permission|install/i],
    ['failed', /retry|try again/i],
  ] as const)('shows %s with guidance instead of an empty or stale picker', (error, message) => {
    expect(picker({ error }, 'studio/office')).toMatchObject({
      ...noSelection, status: error, message: expect.stringMatching(message),
    });
  });
});
