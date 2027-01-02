import { checksFor, readCheckLists } from '../state/checks';
import type { OfficeConfig } from '../state/checks';
import type { OfficeState } from '../state/types';
import { createGitHubSource, unreadState } from './github';
import type { GitHubConfig, GitHubSource, RateLimit } from './github';

const CHOOSE_FIRST =
  'Choose a repository under Your repositories to see it live.';

export interface Live {
  hasRepository: () => boolean;
  /** Whether the chosen repository was read, or is being read now. A cancelled read does not count. */
  wasRequested: () => boolean;
  isRefreshing: () => boolean;
  current: () => OfficeState;
  rateLimit: () => RateLimit | null;
  /** True when this changed the repository. What was read before is dropped. */
  choose: (fullName: string | null) => boolean;
  /** True when the answer still counts: the same repository, and not cancelled. */
  refresh: () => Promise<boolean>;
  /** Ends a refresh that is running. It starts no further read and changes nothing. */
  cancel: () => void;
}

/** Live follows the picker: one source for the chosen repository, or none. */
export function createLive(
  config: Omit<GitHubConfig, 'owner' | 'repo'> & Pick<OfficeConfig, 'repositories'>,
  deps: { fetch?: typeof fetch; now?: () => Date } = {},
): Live {
  const now = deps.now ?? (() => new Date());
  const lists = readCheckLists(config);
  let chosen: string | null = null;
  let source: GitHubSource | null = null;
  let requested = false;
  let refreshing = false;
  /** Counts the cancelled refreshes, so that one which ends late knows it was cancelled. */
  let cancelled = 0;

  function cancel(): void {
    if (!refreshing) return;
    source?.cancel();
    cancelled += 1;
    refreshing = false;
    requested = false;
  }

  return {
    hasRepository: () => source !== null,
    wasRequested: () => requested,
    isRefreshing: () => refreshing,
    current: () =>
      source?.current() ??
      unreadState(null, now().toISOString(), CHOOSE_FIRST, config.team),
    rateLimit: () => source?.rateLimit() ?? null,
    choose(fullName) {
      if (fullName === chosen) return false;
      cancel();
      chosen = fullName;
      requested = false;
      const [owner, repo] = fullName?.split('/') ?? [];
      source =
        fullName && owner && repo
          ? createGitHubSource(
              { ...config, owner, repo, expectedChecks: checksFor(lists, fullName) },
              deps,
            )
          : null;
      return true;
    },
    async refresh() {
      if (!source) return false;
      const before = cancelled;
      requested = true;
      refreshing = true;
      await source.refresh();
      if (cancelled !== before) return false;
      refreshing = false;
      return true;
    },
    cancel,
  };
}
