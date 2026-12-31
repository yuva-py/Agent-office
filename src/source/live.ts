import type { OfficeState } from '../state/types';
import { createGitHubSource, unreadState } from './github';
import type { GitHubConfig, GitHubSource, RateLimit } from './github';

const CHOOSE_FIRST =
  'Choose a repository under Your repositories to see it live.';

export interface Live {
  hasRepository: () => boolean;
  /** Whether the chosen repository was ever read, or is being read now. */
  wasRequested: () => boolean;
  isRefreshing: () => boolean;
  current: () => OfficeState;
  rateLimit: () => RateLimit | null;
  /** True when this changed the repository. What was read before is dropped. */
  choose: (fullName: string | null) => boolean;
  /** True when the answer still belongs to the chosen repository. */
  refresh: () => Promise<boolean>;
}

/** Live follows the picker: one source for the chosen repository, or none. */
export function createLive(
  config: Omit<GitHubConfig, 'owner' | 'repo'>,
  deps: { fetch?: typeof fetch; now?: () => Date } = {},
): Live {
  const now = deps.now ?? (() => new Date());
  let chosen: string | null = null;
  let source: GitHubSource | null = null;
  let requested = false;
  let refreshing = false;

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
      chosen = fullName;
      requested = false;
      refreshing = false;
      const [owner, repo] = fullName?.split('/') ?? [];
      source =
        owner && repo
          ? createGitHubSource({ ...config, owner, repo }, deps)
          : null;
      return true;
    },
    async refresh() {
      const asked = source;
      if (!asked) return false;
      requested = true;
      refreshing = true;
      await asked.refresh();
      if (asked !== source) return false;
      refreshing = false;
      return true;
    },
  };
}
