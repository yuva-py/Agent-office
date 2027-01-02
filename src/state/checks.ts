import type { CheckRule, CheckRun } from './types';

/*
 * Which check results count. The office and the runner both use these rules. Any app
 * with access can report a check under any name, so a name alone proves nothing.
 */

/** The ID of GitHub's own app. An ID never changes, while a name and a slug can. */
export const GITHUB_ACTIONS = 15368;

/** A plain name means GitHub Actions. */
export type CheckEntry = string | CheckRule;

export interface OfficeConfig {
  appSlug: string;
  mailboxBranch: string;
  /** For every repository without its own list. */
  expectedChecks: CheckEntry[];
  /** Replaces the general list for single repositories, by `owner/name`. */
  repositories?: Record<string, { expectedChecks: CheckEntry[] }>;
}

export type CheckLists = Pick<OfficeConfig, 'expectedChecks' | 'repositories'>;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isName = (value: unknown): value is string =>
  typeof value === 'string' && value !== '' && value.trim() === value;
const hasOnly = (value: Record<string, unknown>, keys: readonly string[]) =>
  Object.keys(value).every((key) => keys.includes(key));

function isEntry(value: unknown): value is CheckEntry {
  if (!isRecord(value)) return isName(value);
  return (
    hasOnly(value, ['name', 'appId']) &&
    isName(value.name) &&
    Number.isSafeInteger(value.appId) &&
    (value.appId as number) > 0
  );
}

const toRule = (entry: CheckEntry): CheckRule =>
  typeof entry === 'string'
    ? { name: entry, appId: GITHUB_ACTIONS }
    : { name: entry.name, appId: entry.appId };

export const toRules = (entries: readonly CheckEntry[]): CheckRule[] => entries.map(toRule);

/** Reads a list strictly, because a typing error must not loosen a rule. */
export function readCheckEntries(value: unknown, where = 'expectedChecks'): CheckEntry[] {
  if (!Array.isArray(value) || value.length === 0) {
    throw new Error(`${where} must be a list with at least one check`);
  }
  const bad = value.findIndex((entry) => !isEntry(entry));
  if (bad !== -1) {
    throw new Error(`${where} needs a name, or a name and a numeric appId, at position ${bad + 1}`);
  }
  const entries = value as CheckEntry[];
  const keys = toRules(entries).map(({ name, appId }) => `${appId} ${name}`);
  const again = keys.findIndex((key, i) => keys.indexOf(key) !== i);
  if (again !== -1) {
    throw new Error(`${where} has ${describeRule(toRule(entries[again]!))} twice`);
  }
  return entries;
}

// GitHub treats `Mira/Studio` and `mira/studio` as one repository
const repoKey = (fullName: string) => fullName.toLowerCase();

/** Both kinds of lists. Nothing falls back to another list when one cannot be read. */
export function readCheckLists({
  expectedChecks,
  repositories,
}: {
  expectedChecks?: unknown;
  repositories?: unknown;
}): CheckLists {
  try {
    const general = readCheckEntries(expectedChecks);
    if (repositories === undefined) return { expectedChecks: general };
    if (!isRecord(repositories)) throw new Error('repositories must be an object');
    const seen = new Set<string>();
    for (const [name, own] of Object.entries(repositories)) {
      if (!/^[\w.-]+\/[\w.-]+$/.test(name)) throw new Error(`"${name}" is not "owner/name"`);
      if (seen.has(repoKey(name))) throw new Error(`${name} is there twice`);
      seen.add(repoKey(name));
      if (!isRecord(own) || !hasOnly(own, ['expectedChecks'])) {
        throw new Error(`${name} may only have expectedChecks`);
      }
      readCheckEntries(own.expectedChecks, `expectedChecks of ${name}`);
    }
    return { expectedChecks: general, repositories: repositories as OfficeConfig['repositories'] };
  } catch (error) {
    throw new Error(`office.config.json cannot be used: ${(error as Error).message}`);
  }
}

export function readOfficeConfig(value: unknown): OfficeConfig {
  const problem = (text: string) => new Error(`office.config.json cannot be used: ${text}`);
  if (!isRecord(value)) throw problem('it is not an object');
  const known = ['appSlug', 'mailboxBranch', 'expectedChecks', 'repositories'];
  if (!hasOnly(value, known)) throw problem('it has an unknown key');
  const { appSlug, mailboxBranch } = value;
  if (!isName(appSlug) || !isName(mailboxBranch)) {
    throw problem('it needs an appSlug and a mailboxBranch');
  }
  return { appSlug, mailboxBranch, ...readCheckLists(value) };
}

/** The list for one repository: its own, or else the general one. Never a mixture. */
export function checksFor({ expectedChecks, repositories = {} }: CheckLists, fullName: string): CheckEntry[] {
  const own = Object.entries(repositories).find(([name]) => repoKey(name) === repoKey(fullName));
  return own ? own[1].expectedChecks : expectedChecks;
}

const describeApp = (appId: number | undefined, slug?: string): string => {
  if (appId === GITHUB_ACTIONS) return 'GitHub Actions';
  if (appId === undefined) return slug ? `${slug} (no valid app ID)` : 'an unnamed app';
  return slug ? `${slug} (app ${appId})` : `app ${appId}`;
};

export const describeRule = ({ name, appId }: CheckRule): string =>
  `${name} from ${describeApp(appId)}`;

/** The app behind a result, or the one that a missing result has to come from. */
export const describeReporter = ({ appId, app }: CheckRun): string => describeApp(appId, app);

/** Marks each result, and adds a "missing" for every rule without one. */
export function judgeChecks(results: readonly CheckRun[], rules: readonly CheckRule[]): CheckRun[] {
  const judged = results.map((result): CheckRun => {
    if (rules.some((rule) => matches(result, rule))) return { ...result, counts: true };
    const ignored = rules.some(({ name }) => name === result.name)
      ? 'not trusted for it'
      : 'not required';
    return { ...result, counts: false, ignored };
  });
  const missing = rules
    .filter((rule) => !results.some((result) => matches(result, rule)))
    .map(({ name, appId }): CheckRun => {
      const others = judged.filter((result) => result.name === name && !result.counts);
      const names = [...new Set(others.map(describeReporter))];
      return {
        name,
        appId,
        counts: true,
        status: 'missing',
        detail: names.length
          ? `${names.join(' and ')} reported ${name}, but ${names.length > 1 ? 'are' : 'is'} not trusted for it.`
          : 'No result for this head',
      };
    });
  return [...judged, ...missing];
}

const matches = ({ name, appId }: CheckRun, rule: CheckRule) =>
  name === rule.name && appId === rule.appId;

/** All results of every rule must pass. The newest one does not outweigh the others. */
export function requiredState(
  checks: readonly CheckRun[],
  rules: readonly CheckRule[],
): 'pass' | 'fail' | 'pending' | 'missing' {
  const states = rules.map((rule) => {
    const results = checks.filter((check) => check.counts === true && matches(check, rule));
    for (const state of ['fail', 'pending'] as const) {
      if (results.some(({ status }) => status === state)) return state;
    }
    // A skipped check proves nothing
    return results.length > 0 && results.every(({ status }) => status === 'pass') ? 'pass' : 'missing';
  });
  if (states.length === 0) return 'missing';
  return (['fail', 'missing', 'pending'] as const).find((state) => states.includes(state)) ?? 'pass';
}

const OUTCOME = { fail: 'failed', pending: 'is pending' } as const;

/** What went wrong among the results that do not count, or null. */
export function checkWarning(checks: readonly CheckRun[]): string | null {
  const bad = checks.flatMap((check) => {
    const { name, status, counts, ignored } = check;
    return counts === false && (status === 'fail' || status === 'pending')
      ? [`${name} from ${describeReporter(check)} ${OUTCOME[status]} (${ignored})`]
      : [];
  });
  return bad.length ? `Not counted: ${bad.join(', ')}.` : null;
}
