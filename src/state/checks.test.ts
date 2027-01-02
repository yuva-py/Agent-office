import { describe, expect, it } from 'vitest';
import officeConfig from '../../office.config.json';
import {
  checksFor, checkWarning, describeRule, readCheckEntries, readOfficeConfig, requiredState, toRules,
} from './checks';
import type { CheckRun } from './types';

const ACTIONS = 15368;
const custom = { name: 'build', appId: 77 };

describe('a list of required checks', () => {
  it('reads a plain name as GitHub Actions and keeps every entry as it was written', () => {
    const entries = readCheckEntries(['Unit tests', custom]);
    expect(entries).toEqual(['Unit tests', custom]);
    expect(toRules(entries)).toEqual([{ name: 'Unit tests', appId: ACTIONS }, custom]);
    expect(toRules(entries).map(describeRule)).toEqual(['Unit tests from GitHub Actions', 'build from app 77']);
  });

  it('accepts one name from two apps', () => {
    expect(readCheckEntries(['build', custom])).toHaveLength(2);
  });

  it.each<[string, unknown]>([
    ['nothing', undefined],
    ['null', null],
    ['one name instead of a list', 'Unit tests'],
    ['an empty list', []],
    ['an empty name', ['']],
    ['a name with outer spaces', [' Unit tests']],
    ['a number', [15368]],
    ['null in the list', [null]],
    ['a list in the list', [['Unit tests']]],
    ['no ID', [{ name: 'build' }]],
    ['no name', [{ appId: 77 }]],
    ['an ID as text', [{ name: 'build', appId: '77' }]],
    ['a slug as ID', [{ name: 'build', appId: 'github-actions' }]],
    ['zero', [{ name: 'build', appId: 0 }]],
    ['a negative ID', [{ name: 'build', appId: -77 }]],
    ['a fraction', [{ name: 'build', appId: 7.7 }]],
    ['an ID too large to be exact', [{ name: 'build', appId: 2 ** 53 }]],
    ['a null ID', [{ name: 'build', appId: null }]],
    ['an unknown key', [{ ...custom, slug: 'some-ci' }]],
    ['a misspelled key', [{ name: 'build', appID: 77 }]],
    ['the same name twice', ['build', 'build']],
    ['the same rule twice', [custom, { ...custom }]],
    ['GitHub Actions twice, once by its ID', ['build', { name: 'build', appId: ACTIONS }]],
  ])('refuses %s', (_, value) => {
    expect(() => readCheckEntries(value)).toThrow(/expectedChecks/);
  });
});

describe('the office configuration', () => {
  const file = { appSlug: 'x', mailboxBranch: 'office/mailbox', expectedChecks: ['Unit tests'] };

  it('of this repository can be used', () => {
    const { expectedChecks } = readOfficeConfig(officeConfig);
    expect(toRules(expectedChecks)).toEqual([
      { name: 'Unit tests', appId: ACTIONS }, { name: 'Acceptance tests', appId: ACTIONS },
    ]);
  });

  it('replaces the general list for a named repository, however the name is written', () => {
    const config = readOfficeConfig({ ...file, repositories: { 'Mira/Studio': { expectedChecks: [custom] } } });
    expect(checksFor(config, 'mira/studio')).toEqual([custom]);
    expect(checksFor(config, 'MIRA/STUDIO')).toEqual([custom]);
    expect(checksFor(config, 'mira/studio2')).toEqual(['Unit tests']);
    expect(checksFor(config, 'constructor/toString')).toEqual(['Unit tests']);
  });

  it.each<[string, unknown]>([
    ['no object', []],
    ['an unknown key', { ...file, repositoriess: {} }],
    ['no general list', { ...file, expectedChecks: undefined }],
    ['no mailbox branch', { ...file, mailboxBranch: '' }],
    ['repositories as a list', { ...file, repositories: [] }],
    ['a null for repositories', { ...file, repositories: null }],
    ['a name without an owner', { ...file, repositories: { studio: { expectedChecks: [custom] } } }],
    ['a pattern', { ...file, repositories: { 'mira/*': { expectedChecks: [custom] } } }],
    ['a list without its key', { ...file, repositories: { 'mira/studio': [custom] } }],
    ['a repository without a list', { ...file, repositories: { 'mira/studio': {} } }],
    ['a repository with an empty list', { ...file, repositories: { 'mira/studio': { expectedChecks: [] } } }],
    ['an unknown key for a repository', { ...file, repositories: { 'mira/studio': { expectedChecks: [custom], trust: true } } }],
    ['one repository in two spellings', { ...file, repositories: {
      'mira/studio': { expectedChecks: [custom] }, 'Mira/Studio': { expectedChecks: ['Unit tests'] },
    } }],
  ])('is refused with %s', (_, value) => {
    expect(() => readOfficeConfig(value)).toThrow(/^office\.config\.json cannot be used: /);
  });
});

describe('results that count', () => {
  const run = (status: CheckRun['status'], change: Partial<CheckRun> = {}): CheckRun =>
    ({ name: 'build', appId: 77, status, counts: true, ...change });
  const rules = [custom];

  it.each<[string, CheckRun[], string]>([
    ['one pass', [run('pass')], 'pass'],
    ['nothing', [], 'missing'],
    ['a pass and a failure', [run('pass'), run('fail')], 'fail'],
    ['a pass and a running one', [run('pending'), run('pass')], 'pending'],
    ['a pass and a skipped one', [run('pass'), run('skipped')], 'missing'],
    ['a result that does not count', [run('pass', { counts: false })], 'missing'],
    ['a result nobody judged', [run('pass', { counts: undefined })], 'missing'],
    ['another app', [run('pass', { appId: 78 })], 'missing'],
  ])('are %s', (_, checks, state) => {
    expect(requiredState(checks, rules)).toBe(state);
  });

  it('must exist for at least one rule', () => {
    expect(requiredState([run('pass')], [])).toBe('missing');
  });

  it('leave others visible, with the reason', () => {
    expect(checkWarning([run('pass'), run('skipped', { counts: false })])).toBeNull();
    expect(checkWarning([
      run('pass'),
      run('fail', { counts: false, name: 'lint', app: 'some-ci', ignored: 'not required' }),
      run('pending', { counts: false, app: 'some-ci', appId: 78, ignored: 'not trusted for it' }),
    ])).toBe('Not counted: lint from some-ci (app 77) failed (not required), build from some-ci (app 78) is pending (not trusted for it).');
  });
});
