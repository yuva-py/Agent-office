export interface Installation {
  account: string;
  manageUrl: string;
  repositories: string[];
  suspended?: true;
}

export type RepoResult =
  | { installations: Installation[] }
  | { error: 'signed-out' | 'revoked' | 'failed'; reason?: 'too-large' };

export interface RepoPickerView {
  status: 'install' | 'empty' | 'ready' | 'signed-out' | 'revoked' | 'failed';
  message: string;
  options: string[];
  selected: string | null;
  installUrl: string;
  manageUrls: string[];
  /** Everything the page should link to, in order. */
  links: { label: string; url: string }[];
}

const LIVE_NOTICE =
  'Your choice lasts until this page closes. Live still reads the repository in office.config.json until T-007.';

const ERROR_MESSAGES = {
  'signed-out': 'Your sign-in has ended. Sign in again to see repositories.',
  revoked:
    'The GitHub App no longer has access. Check its permissions on GitHub or install it again, then check again here.',
  failed: 'GitHub did not give a complete answer. Please try again shortly.',
  'too-large':
    'You have more repositories than one check can read: the limit is 50 GitHub requests. No partial list is shown. Give the app access to fewer repositories, then try again.',
};

function suspendedNote(installations: Installation[]): string {
  const accounts = installations
    .filter((installation) => installation.suspended)
    .map((installation) => installation.account);
  return accounts.length > 0
    ? `Access is suspended for ${accounts.join(', ')}. Its owner can restore it on GitHub.`
    : '';
}

export function deriveRepoPicker(
  result: RepoResult,
  selectedFullName: string | null,
  appSlug: string,
): RepoPickerView {
  const installUrl = `https://github.com/apps/${appSlug}/installations/new`;
  const nothing = { options: [], selected: null, installUrl, manageUrls: [] };
  const adjust = { label: 'Install or adjust the GitHub App', url: installUrl };

  if ('error' in result) {
    const { error, reason } = result;
    const links =
      error === 'signed-out'
        ? [{ label: 'Sign in with GitHub', url: '/auth/login' }]
        : error === 'revoked' || reason
          ? [adjust]
          : [];
    const message = ERROR_MESSAGES[reason ?? error];
    return { ...nothing, status: error, message, links };
  }

  const { installations } = result;
  if (installations.length === 0) {
    return {
      ...nothing,
      status: 'install',
      message:
        'Install the read-only GitHub App and choose which repositories it may read. It cannot change anything.',
      links: [{ label: 'Install the GitHub App', url: installUrl }],
    };
  }

  const options = [
    ...new Set(installations.flatMap(({ repositories }) => repositories)),
  ].sort((a, b) => a.localeCompare(b));
  const suspended = suspendedNote(installations);
  const allSuspended = installations.every((one) => one.suspended);
  const main =
    options.length > 0
      ? LIVE_NOTICE
      : allSuspended
        ? ''
        : 'The app is installed, but there are no repositories you can both access. Adjust its repository access on GitHub, or ask the account owner to.';
  return {
    status: options.length > 0 ? 'ready' : 'empty',
    message: [suspended, main].filter(Boolean).join(' '),
    options,
    selected:
      selectedFullName !== null && options.includes(selectedFullName)
        ? selectedFullName
        : null,
    installUrl,
    manageUrls: installations.map(({ manageUrl }) => manageUrl),
    links: [
      ...installations.map(({ account, manageUrl, suspended }) => ({
        label: `Manage access for ${account}${suspended ? ' (suspended)' : ''}`,
        url: manageUrl,
      })),
      { label: 'Add another account', url: installUrl },
    ],
  };
}
