import { deriveRepoPicker } from '../state/repoPicker';
import type { RepoPickerView, RepoResult } from '../state/repoPicker';

const FAILED: RepoResult = { error: 'failed' };

/** Asks the Worker for the user's repositories. Never rejects. */
async function readRepositories(doFetch: typeof fetch): Promise<RepoResult> {
  try {
    const response = await doFetch('/auth/repositories');
    const body = (await response.json()) as RepoResult;
    if (response.ok) return 'installations' in body ? body : FAILED;
    const known =
      'error' in body &&
      ['signed-out', 'revoked', 'failed'].includes(body.error);
    return known ? body : FAILED;
  } catch {
    return FAILED;
  }
}

export interface RepoSource {
  check: () => Promise<void>;
  choose: (fullName: string) => void;
}

/** Keeps the list and the choice in memory. Shows null while it is checking. */
export function createRepoSource(
  appSlug: string,
  show: (view: RepoPickerView | null) => void,
  doFetch: typeof fetch = (...args) => fetch(...args),
): RepoSource {
  let result: RepoResult | null = null;
  let selected: string | null = null;
  let latestCheck = 0;

  function update(): void {
    const view = result && deriveRepoPicker(result, selected, appSlug);
    if (view) selected = view.selected;
    show(view);
  }

  return {
    async check() {
      latestCheck += 1;
      const thisCheck = latestCheck;
      result = null;
      update();
      const answer = await readRepositories(doFetch);
      if (thisCheck !== latestCheck) return;
      result = answer;
      update();
    },
    choose(fullName) {
      if (!result) return;
      selected = fullName;
      update();
    },
  };
}
