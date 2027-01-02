/** What a builder may change. Paths use `/` and are relative to the repository. */
export interface PathRules {
  allowed: readonly string[];
  /** Configuration that Yuvaraj opens up for this run. */
  allowedConfig: readonly string[];
}

/** Files that steer agents, reviews or automation. No run file can open these. */
const ALWAYS_PROTECTED = [
  '**/.git*',
  '**/.git*/**',
  '**/.claude/**',
  '**/.codex/**',
  '**/.agents/**',
  '**/.mcp.json',
  '**/CLAUDE*.md',
  '**/AGENTS*.md',
  'tests/acceptance/**',
  'reviews/**',
  // Says which apps the office trusts
  '**/office.config.json',
];

/** Files that decide what the checks do. A run file can open single ones. */
const PROTECTED_CONFIG = [
  '**/package.json',
  '**/package-lock.json',
  '**/npm-shrinkwrap.json',
  '**/yarn.lock',
  '**/pnpm-lock.yaml',
  '**/pnpm-workspace.yaml',
  '**/bun.lock*',
  '**/.npmrc',
  '**/.yarnrc*',
  '**/tsconfig*.json',
  '**/vite*.config.*',
  '**/vitest.workspace.*',
  '**/wrangler.*',
  '**/.env*',
  '**/.dev.vars*',
  '**/.husky/**',
];

/** `*` stays inside one folder and `**` crosses folders. Nothing else is special. */
function toPattern(glob: string, flags = ''): RegExp {
  const source = glob
    .split(/(\*\*\/|\*\*|\*)/)
    .map((part) =>
      part === '**/'
        ? '(?:.*/)?'
        : part === '**'
          ? '.*'
          : part === '*'
            ? '[^/]*'
            : part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'),
    )
    .join('');
  return new RegExp(`^${source}$`, flags);
}

// Some file systems treat `Claude.md` and `CLAUDE.md` as one file
const always = ALWAYS_PROTECTED.map((glob) => toPattern(glob, 'i'));
const config = PROTECTED_CONFIG.map((glob) => toPattern(glob, 'i'));
const matches = (patterns: readonly RegExp[], path: string) =>
  patterns.some((pattern) => pattern.test(path));

/** A plain relative path, so a pattern cannot be tricked by its spelling. */
export function isPlainPath(path: string): boolean {
  return (
    path.length > 0 &&
    !/[\\\x00-\x1f\x7f]/.test(path) &&
    path.split('/').every((part) => part !== '' && part !== '.' && part !== '..')
  );
}

/** Why a builder may not change this path, or null when it may. */
export function pathIssue(path: string, rules: PathRules): string | null {
  if (!isPlainPath(path)) return `${JSON.stringify(path)} is not a plain path`;
  if (matches(always, path)) return `${path} is protected`;
  if (matches(config, path)) {
    return matches(rules.allowedConfig.map((glob) => toPattern(glob)), path)
      ? null
      : `${path} is protected configuration`;
  }
  return matches(rules.allowed.map((glob) => toPattern(glob)), path)
    ? null
    : `${path} is outside the allowed paths`;
}
