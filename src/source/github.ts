import type {
  BoardStage,
  CheckRule,
  CheckRun,
  CheckStatus,
  CommitInfo,
  OfficeState,
  PullRequestInfo,
  Task,
  TaskBlocker,
  TeamMember,
  Verdict,
} from '../state/types';
import {
  desksFor,
  findBuilder,
  findDecider,
  holderOf,
  PILOT_TEAM,
  teamIssue,
} from '../state/team';
import { judgeChecks, readCheckEntries, toRules } from '../state/checks';
import type { CheckEntry } from '../state/checks';
import { formatUtcTime } from '../state/view';

export interface GitHubConfig {
  owner: string;
  repo: string;
  mailboxBranch: string;
  /** The checks that have to pass, each from the one app that is trusted for it. */
  expectedChecks: CheckEntry[];
  /** Who works here. The pilot team when omitted. */
  team?: readonly TeamMember[];
}

export interface RateLimit {
  limit: number;
  remaining: number;
  resetAt: string; // ISO-8601 UTC timestamp
}

export interface GitHubSource {
  /** Last known state; unverified until the first refresh succeeds. */
  current: () => OfficeState;
  rateLimit: () => RateLimit | null;
  /** Never rejects: a failed refresh resolves to an unverified state. */
  refresh: () => Promise<OfficeState>;
  /** Ends the running refresh. It starts no further read, and its answers no longer count. */
  cancel: () => void;
}

type Json = Record<string, unknown>;

interface BoardRecord {
  task: Task;
  prNumber: number | null;
}

interface Mailbox {
  sha: string;
  records: BoardRecord[];
  handoff: string | null;
}

interface Head {
  sha: string | null;
  pr: PullRequestInfo | null;
  /** The PR's own branch, to catch a board record that names another one. */
  prBranch: string | null;
}

interface HeadEvidence {
  commit: CommitInfo | null;
  checks: CheckRun[];
}

interface Snapshot {
  mailbox: Mailbox;
  heads: Head[];
  evidence: HeadEvidence[];
  verifiedAt: string;
}

class GitHubError extends Error {
  constructor(
    message: string,
    readonly status: number | null = null,
  ) {
    super(message);
  }
}

/** Something changed on GitHub while the snapshot was being collected. */
class MovedError extends Error {}

const FULL_SHA = /^[0-9a-f]{40}$/i;
const REQUEST_TIMEOUT_MS = 15_000;
const DEFAULT_BACKOFF_MS = 60_000;

const STAGES: readonly BoardStage[] = [
  'todo',
  'tests',
  'plan',
  'building',
  'review',
  'changes',
  'blocked',
  'merged',
  'cancelled',
];
/** The number of a verdict file. Leading zeros are allowed. */
const VERDICT_FILE = /^(\d+)\.json$/;
const VERDICTS: Record<Verdict['kind'], readonly Verdict['verdict'][]> = {
  plan: ['PLAN_OK', 'PLAN_CHANGES'],
  code: ['APPROVED', 'CHANGES'],
};

function isObject(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function isoTime(value: unknown): string | undefined {
  const raw = text(value);
  return raw && !Number.isNaN(Date.parse(raw))
    ? new Date(raw).toISOString()
    : undefined;
}

function oneOf<T extends string>(
  value: unknown,
  allowed: readonly T[],
): T | undefined {
  return allowed.find((item) => item === value);
}

function isPrNumber(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) > 0;
}

function parseBoardRecord(
  raw: unknown,
  team: readonly TeamMember[] | undefined,
): BoardRecord {
  const members = team ?? PILOT_TEAM;
  if (!isObject(raw)) {
    throw new GitHubError('BOARD.md has a task record that is not an object.');
  }
  const issues: string[] = [];
  const need = <T>(value: T | undefined, field: string, fallback: T): T => {
    if (value === undefined) issues.push(`${field} is missing or invalid`);
    return value ?? fallback;
  };

  const id = need(text(raw.id), 'id', '(no id)');
  const rawBranch = text(raw.branch);
  const branch = need(
    rawBranch?.includes('..') ? undefined : rawBranch,
    'branch',
    '',
  );
  let prNumber: number | null = null;
  if (isPrNumber(raw.pr)) {
    prNumber = raw.pr;
  } else if (raw.pr !== null && raw.pr !== undefined) {
    issues.push('pr is not a PR number');
  }

  let blocker: TaskBlocker | null = null;
  if (isObject(raw.blocker)) {
    blocker = {
      owner: need(
        findDecider(members, raw.blocker.owner)?.id,
        'blocker.owner',
        // Kept as written, so nobody else is named as the one who decides
        text(raw.blocker.owner) ?? '',
      ),
      question: need(text(raw.blocker.question), 'blocker.question', ''),
      since: need(isoTime(raw.blocker.since), 'blocker.since', ''),
      resumeStage: oneOf(raw.blocker.resumeStage, STAGES),
    };
  } else if (raw.blocker !== null && raw.blocker !== undefined) {
    issues.push('blocker is not a record');
  }

  const task: Task = {
    id,
    title: text(raw.title) ?? id,
    owner: need(
      findBuilder(members, raw.owner)?.id,
      'owner',
      // A configured team never sees work move to someone else's desk
      team ? (text(raw.owner) ?? '') : 'builder',
    ),
    stage: need(oneOf(raw.stage, STAGES), 'stage', 'todo'),
    branch,
    pr: null,
    doneWhen: need(text(raw.doneWhen), 'doneWhen', ''),
    blocker,
    latestCommit: null,
    checks: [],
    verdicts: [],
    planRevision: text(raw.planRevision),
    lessonRecorded: raw.lessonRecorded === true,
    startedAt: isoTime(raw.startedAt) ?? '',
    reviewRequestedAt: isoTime(raw.reviewRequestedAt),
  };
  if (issues.length > 0) task.recordIssue = issues.join('; ');
  return { task, prNumber };
}

/** Each fenced ```json block in BOARD.md holds one task record or an array of them. */
function parseBoard(
  markdown: string,
  team: readonly TeamMember[] | undefined,
): BoardRecord[] {
  const blocks = [
    ...markdown
      .replaceAll('\r\n', '\n')
      .matchAll(/^```json[^\n]*\n([\s\S]*?)^```/gm),
  ].map((match) => match[1]!);
  if (blocks.length === 0) {
    throw new GitHubError('BOARD.md has no fenced JSON task records.');
  }
  const records = blocks.flatMap((block) => {
    try {
      const parsed: unknown = JSON.parse(block);
      return Array.isArray(parsed) ? parsed : [parsed];
    } catch {
      throw new GitHubError('BOARD.md has a JSON block that cannot be parsed.');
    }
  });
  const parsed = records.map((record) => parseBoardRecord(record, team));
  for (const { task } of parsed) {
    if (parsed.filter((other) => other.task.id === task.id).length > 1) {
      task.recordIssue ??= `${task.id} appears more than once on the board`;
    }
  }
  return parsed;
}

function parseVerdict(
  body: string,
  taskId: string,
  sequence: number,
  reviewerId: string,
): Verdict | string {
  let raw: unknown;
  try {
    raw = JSON.parse(body);
  } catch {
    return 'is not valid JSON';
  }
  if (!isObject(raw)) return 'is not a JSON object';
  if (raw.task !== taskId) return 'names a different task';
  if (raw.sequence !== sequence) return 'has a sequence that clashes with its name';
  const kind = oneOf(raw.kind, ['plan', 'code'] as const);
  if (!kind) return 'has an unknown kind';
  const verdict = oneOf(
    text(raw.verdict)?.replace(' ', '_'),
    VERDICTS[kind],
  );
  if (!verdict) return 'has an unknown verdict';
  const headSha = text(raw.headSha);
  if (kind === 'code' && !(headSha && FULL_SHA.test(headSha))) {
    return 'does not name a full head SHA';
  }
  const baseSha = kind === 'code' ? (raw.baseSha ?? undefined) : undefined;
  if (baseSha !== undefined && !(typeof baseSha === 'string' && FULL_SHA.test(baseSha))) {
    return 'does not name its target with a full SHA';
  }
  if (kind === 'code' && !isPrNumber(raw.pr)) return 'does not name a PR';
  if (raw.reviewer !== reviewerId) return `was not reviewed by ${reviewerId}`;
  const at = isoTime(raw.at);
  if (!at) return 'has no valid time';
  return {
    task: taskId,
    sequence,
    kind,
    verdict,
    pr: isPrNumber(raw.pr) ? raw.pr : undefined,
    headSha,
    baseSha,
    planRevision: text(raw.planRevision),
    reviewer: reviewerId,
    publishedBy: text(raw.publishedBy) ?? 'unknown',
    at,
    lesson: text(raw.lesson),
    note: text(raw.note),
  };
}

/**
 * Why the order of a task's verdicts is unclear, or null. 1.json and 001.json are both
 * number 1, and neither their times nor their places say which one counts.
 */
function numberingIssue(folder: string, names: string[]): string | null {
  const byNumber = new Map<number, string[]>();
  for (const name of names) {
    const number = Number.parseInt(name, 10);
    byNumber.set(number, [...(byNumber.get(number) ?? []), name]);
  }
  const shared = [...byNumber].find(([, same]) => same.length > 1);
  return shared
    ? `${folder} has ${shared[1].sort().join(', ')}, which share the verdict number ${shared[0]}`
    : null;
}

function checkStatus(run: Json): CheckStatus {
  if (run.status !== 'completed') return 'pending';
  switch (run.conclusion) {
    case 'success':
      return 'pass';
    case 'failure':
    case 'timed_out':
    case 'cancelled':
    case 'action_required':
    case 'startup_failure':
      return 'fail';
    default:
      // skipped, neutral, stale and anything unknown prove nothing
      return 'skipped';
  }
}

/** A result that cannot be read might be a failure, so it must not just drop out. */
const isResult = (run: unknown): run is Json & { name: string } =>
  isObject(run) &&
  text(run.name) !== undefined &&
  typeof run.status === 'string' &&
  (run.conclusion == null || typeof run.conclusion === 'string');

function toChecks(runs: (Json & { name: string })[], rules: readonly CheckRule[]): CheckRun[] {
  const results = runs.map((run): CheckRun => {
    const status = checkStatus(run);
    const title = isObject(run.output) ? text(run.output.title) : undefined;
    const conclusion = text(run.conclusion);
    // "Skipped" also covers neutral and stale, so the word itself has to stay
    const detail =
      status === 'skipped' && conclusion !== 'skipped'
        ? [conclusion, title].filter(Boolean).join(': ')
        : title ?? (status === 'pass' ? undefined : conclusion);
    const app = isObject(run.app) ? run.app : {};
    return {
      name: run.name,
      status,
      url: text(run.html_url),
      detail: detail || undefined,
      app: text(app.slug),
      appId: Number.isSafeInteger(app.id) ? (app.id as number) : undefined,
    };
  });
  return judgeChecks(results, rules);
}

/** Everything about a head that must stay put; mergeability is computed lazily by GitHub. */
function fingerprint({ sha, pr }: Head): string {
  return JSON.stringify([
    sha,
    pr?.state,
    pr?.draft,
    pr?.merged,
    pr?.baseBranch,
    pr?.targetSha,
  ]);
}

function toOfficeState(base: OfficeState, snapshot: Snapshot): OfficeState {
  const { mailbox, heads, evidence, verifiedAt } = snapshot;
  const tasks = mailbox.records.map(({ task, prNumber }, i): Task => {
    const head = heads[i]!;
    const { commit, checks } = evidence[i]!;
    let recordIssue = task.recordIssue;
    if (prNumber && !head.pr) {
      recordIssue ??= `PR #${prNumber} was not found`;
    } else if (head.pr && head.prBranch !== task.branch) {
      recordIssue ??= `PR #${prNumber} comes from ${head.prBranch}, not ${task.branch}`;
    }
    return {
      ...task,
      pr: head.pr,
      latestCommit: commit,
      checks,
      startedAt: task.startedAt || commit?.at || verifiedAt,
      recordIssue,
    };
  });
  const handoff = mailbox.handoff
    ?.split(/\r?\n/)
    .map((line) => line.replace(/^#+\s*/, '').trim())
    .find(Boolean);
  return {
    ...base,
    mailboxSha: mailbox.sha,
    description: `Mailbox at ${mailbox.sha.slice(0, 7)}.${
      handoff ? ` Latest handoff: ${handoff.slice(0, 140)}` : ' No handoff yet.'
    }`,
    refresh: {
      status: 'ok',
      lastVerifiedAt: verifiedAt,
      snapshotAt: verifiedAt,
    },
    desks: desksFor(base.team).map((desk) => ({
      ...desk,
      enabled: desk.enabled || tasks.some((task) => task.owner === desk.id),
    })),
    tasks,
  };
}

/** The Live state before anything was read. */
export function unreadState(
  repo: string | null,
  snapshotAt: string,
  error: string,
  team?: readonly TeamMember[],
): OfficeState {
  // A team that cannot be used seats nobody
  const usable = team && teamIssue(team) ? [] : team;
  return {
    id: 'live',
    label: repo ? `Live: ${repo}` : 'Live',
    description: repo ? `Read-only GitHub data for ${repo}.` : error,
    repo: repo ?? '',
    repoUrl: repo ? `https://github.com/${repo}` : 'https://github.com',
    refresh: { status: 'failed', lastVerifiedAt: null, snapshotAt, error },
    team: usable,
    desks: [...desksFor(usable)],
    tasks: [],
  };
}

/** One refresh. Its reads carry it along, so none can slip into a later refresh. */
interface Run {
  signal: AbortSignal;
  /** Reads go on side by side, so a failed refresh must hear every answer before it ends. */
  openReads: Set<Promise<unknown>>;
  denial: GitHubError | null;
}

/** Read-only view of one repository, read through the signed-in Worker. */
export function createGitHubSource(
  config: GitHubConfig,
  deps: { fetch?: typeof fetch; now?: () => Date } = {},
): GitHubSource {
  const doFetch = deps.fetch ?? ((url, init) => fetch(url, init));
  const now = deps.now ?? (() => new Date());
  const slug = `${config.owner}/${config.repo}`;
  const rules = toRules(readCheckEntries(config.expectedChecks));
  const repoUrl = `https://github.com/${slug}`;
  const { team } = config;
  const badTeam = team ? teamIssue(team) : null;
  const reviewerId = holderOf(
    badTeam || !team ? PILOT_TEAM : team,
    'reviewer',
  ).id;

  let rateLimit: RateLimit | null = null;
  let blockedUntil = 0;
  let inFlight: { answer: Promise<OfficeState>; stop: () => void } | null = null;
  // Blobs and commits are addressed by SHA and never change, so re-reading them wastes quota.
  let immutable = new Map<string, unknown>();

  let state: OfficeState = {
    ...unreadState(slug, now().toISOString(), 'Not refreshed yet.', team),
    requiredChecks: rules,
  };
  const { description } = state;

  const rateLimitError = () =>
    new GitHubError(
      `GitHub rate limit reached. Try again after ${formatUtcTime(new Date(blockedUntil).toISOString())}.`,
      429,
    );

  function failure(status: number, path: string): GitHubError {
    const messages: Record<number, string> = {
      401: 'Your sign-in has ended. Choose Check again under Your repositories, then sign in.',
      403: `${slug} can no longer be read. Check the GitHub App’s access under Your repositories.`,
      502: 'GitHub did not give a complete answer. Try again shortly.',
    };
    return new GitHubError(
      messages[status] ?? `The office answered ${status} for ${path}.`,
      status,
    );
  }

  function get(run: Run, path: string, raw = false): Promise<unknown> {
    const read = request(run, path, raw);
    run.openReads.add(read);
    const close = () => run.openReads.delete(read);
    read.then(close, close);
    return read;
  }

  /** Lost access outweighs any other failure, whichever answer came first. */
  function forgetEverything(run: Run, reason: GitHubError): void {
    run.denial ??= reason;
    immutable = new Map();
    // At once, because a cancelled refresh never gets to its own end
    state = { ...failedState(run.denial), tasks: [] };
  }

  function failedState(error: unknown): OfficeState {
    return {
      ...state,
      // The old mailbox and handoff line would read as current
      description,
      refresh: {
        status: 'failed',
        lastVerifiedAt: state.refresh.lastVerifiedAt,
        snapshotAt: now().toISOString(),
        error:
          error instanceof GitHubError
            ? error.message
            : 'GitHub sent data the office could not read.',
      },
    };
  }

  async function request(run: Run, path: string, raw: boolean): Promise<unknown> {
    run.signal.throwIfAborted();
    if (now().getTime() < blockedUntil) throw rateLimitError();
    let res: Response;
    let body: string;
    try {
      res = await doFetch(`/auth/repos/${slug}${path}`, {
        headers: {
          Accept: raw
            ? 'application/vnd.github.raw+json'
            : 'application/vnd.github+json',
        },
        // A cached answer would make the head re-check meaningless
        cache: 'no-store',
        credentials: 'same-origin' /* the session cookie, never a token */,
        signal: AbortSignal.any([run.signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]),
      });
      // A refusal counts by its status, even if its body never arrives
      body = res.ok ? await res.text() : '';
    } catch {
      throw new GitHubError('Could not reach the office server. Check your connection.');
    }
    // An answer that was already on its way must not change what a later refresh shows
    run.signal.throwIfAborted();

    const remaining = res.headers.get('x-ratelimit-remaining');
    const resetMs = Number(res.headers.get('x-ratelimit-reset')) * 1000;
    if (remaining !== null && resetMs > 0) {
      rateLimit = {
        limit: Number(res.headers.get('x-ratelimit-limit')),
        remaining: Number(remaining),
        resetAt: new Date(resetMs).toISOString(),
      };
    }
    if (res.ok) return raw ? body : JSON.parse(body);

    const retryAfter = Number(res.headers.get('retry-after'));
    if (res.status === 429) {
      blockedUntil =
        retryAfter > 0
          ? now().getTime() + retryAfter * 1000
          : remaining === '0' && resetMs > 0
            ? resetMs
            : now().getTime() + DEFAULT_BACKOFF_MS;
      throw rateLimitError();
    }
    const error = failure(res.status, path);
    if (res.status === 401 || res.status === 403) forgetEverything(run, error);
    throw error;
  }

  /** Like get, but a 404 is an answer (null) rather than a failure. */
  async function find(run: Run, path: string): Promise<Json | null> {
    try {
      return (await get(run, path)) as Json;
    } catch (error) {
      if (error instanceof GitHubError && error.status === 404) return null;
      throw error;
    }
  }

  async function getImmutable<T>(run: Run, path: string, raw = false): Promise<T> {
    // A read that ends after access was lost must not fill the new cache
    const cache = immutable;
    if (!cache.has(path)) cache.set(path, await get(run, path, raw));
    return cache.get(path) as T;
  }

  async function readBranchSha(run: Run, branch: string): Promise<string | null> {
    const ref = await find(
      run,
      `/git/ref/heads/${branch.split('/').map(encodeURIComponent).join('/')}`,
    );
    return ref ? (ref.object as { sha: string }).sha : null;
  }

  async function readMailboxSha(run: Run): Promise<string> {
    const sha = await readBranchSha(run, config.mailboxBranch);
    if (!sha) {
      throw new GitHubError(
        `Branch ${config.mailboxBranch} was not found in ${slug}.`,
      );
    }
    return sha;
  }

  /** Reads every file from one mailbox commit, so its files always belong together. */
  async function readMailbox(run: Run): Promise<Mailbox> {
    const sha = await readMailboxSha(run);
    const listing = await getImmutable<{
      truncated: boolean;
      tree: { path: string; type: string; sha: string }[];
    }>(run, `/git/trees/${sha}?recursive=1`);
    if (listing.truncated) {
      throw new GitHubError('The mailbox file list is incomplete.');
    }
    const files = listing.tree.filter((entry) => entry.type === 'blob');
    const readFile = async (path: string): Promise<string | null> => {
      const file = files.find((entry) => entry.path === path);
      return file
        ? getImmutable<string>(run, `/git/blobs/${file.sha}`, true)
        : null;
    };

    const [board, handoff] = await Promise.all([
      readFile('BOARD.md'),
      readFile('HANDOFF.md'),
    ]);
    if (board === null) {
      throw new GitHubError(`BOARD.md was not found on ${config.mailboxBranch}.`);
    }
    const records = parseBoard(board, team);

    await Promise.all(
      records.map(async ({ task }) => {
        const prefix = `reviews/${reviewerId}/${task.id}/`;
        const reviews = files.filter((entry) => entry.path.startsWith(prefix));
        const results = await Promise.all(
          reviews.map(async ({ path }) => {
            const sequence = VERDICT_FILE.exec(path.slice(prefix.length));
            const verdict = sequence
              ? parseVerdict(
                  (await readFile(path)) ?? '',
                  task.id,
                  Number(sequence[1]),
                  reviewerId,
                )
              : 'is not named <n>.json';
            return { path, verdict };
          }),
        );
        for (const { path, verdict } of results) {
          // An unreadable verdict could be a CHANGES, so the task is flagged, not guessed at.
          if (typeof verdict === 'string') {
            task.recordIssue ??= `${path} ${verdict}`;
          } else {
            task.verdicts.push(verdict);
          }
        }
        const names = reviews.map(({ path }) => path.slice(prefix.length));
        task.recordIssue ??=
          numberingIssue(prefix, names.filter((name) => VERDICT_FILE.test(name))) ?? undefined;
        task.verdicts.sort((a, b) => a.sequence - b.sequence);
      }),
    );
    return { sha, records, handoff };
  }

  /** The PR head when the board names a PR, otherwise the task branch. */
  async function readHead(run: Run, { task, prNumber }: BoardRecord): Promise<Head> {
    if (!prNumber) {
      const sha = task.branch ? await readBranchSha(run, task.branch) : null;
      return { sha, pr: null, prBranch: null };
    }
    const pr = await find(run, `/pulls/${prNumber}`);
    if (!pr) return { sha: null, pr: null, prBranch: null };
    const head = pr.head as { sha: string; ref: string };
    return {
      sha: head.sha,
      prBranch: head.ref,
      pr: {
        number: prNumber,
        url: `${repoUrl}/pull/${prNumber}`,
        headSha: head.sha,
        baseBranch: (pr.base as { ref: string }).ref,
        state: pr.state === 'open' ? 'open' : 'closed',
        draft: pr.draft === true,
        mergeable: typeof pr.mergeable === 'boolean' ? pr.mergeable : null,
        merged: pr.merged === true,
        mergedAt: isoTime(pr.merged_at),
      },
    };
  }

  /** All heads, and for every open PR the tip of the branch it targets. */
  async function readHeads(run: Run, records: BoardRecord[]): Promise<Head[]> {
    const heads = await Promise.all(records.map((record) => readHead(run, record)));
    const open = heads.flatMap(({ pr }) => (pr?.state === 'open' ? [pr] : []));
    const targets = new Map(
      await Promise.all(
        [...new Set(open.map(({ baseBranch }) => baseBranch))].map(
          async (branch) => [branch, await readBranchSha(run, branch)] as const,
        ),
      ),
    );
    for (const pr of open) pr.targetSha = targets.get(pr.baseBranch);
    return heads;
  }

  async function readEvidence(run: Run, { sha }: Head): Promise<HeadEvidence> {
    if (!sha) return { commit: null, checks: [] };
    const [commit, result] = await Promise.all([
      getImmutable<{
        message: string;
        author?: { name?: string };
        committer: { date: string };
      }>(run, `/git/commits/${sha}`),
      get(run, `/commits/${sha}/check-runs?per_page=100`) as Promise<{
        total_count: unknown;
        check_runs: unknown;
      }>,
    ]);
    // GitHub sends at most 100 results and says how many there are. Any other number,
    // also a smaller one, means that the answer is not the whole truth
    if (!Array.isArray(result.check_runs) || result.total_count !== result.check_runs.length) {
      throw new GitHubError(`The check list for ${sha.slice(0, 7)} is incomplete.`);
    }
    if (!result.check_runs.every(isResult)) {
      throw new GitHubError(`The check list for ${sha.slice(0, 7)} has a result without a readable name or status.`);
    }
    if (result.check_runs.some((run) => run.head_sha !== sha)) {
      throw new GitHubError(`Checks for ${sha.slice(0, 7)} name another commit.`);
    }
    return {
      commit: {
        sha,
        message: commit.message,
        author: text(commit.author?.name) ?? 'Unknown author',
        at: commit.committer.date,
      },
      checks: toChecks(result.check_runs, rules),
    };
  }

  async function readSnapshot(run: Run): Promise<Snapshot> {
    const mailbox = await readMailbox(run);
    const before = await readHeads(run, mailbox.records);
    const evidence = await Promise.all(before.map((head) => readEvidence(run, head)));

    const closingLook = [readMailboxSha(run), readHeads(run, mailbox.records)] as const;
    // Heads start more reads on their way, so a failure next to them has to wait
    await Promise.allSettled(closingLook);
    const [mailboxSha, after] = await Promise.all(closingLook);
    if (
      mailboxSha !== mailbox.sha ||
      after.some((head, i) => fingerprint(head) !== fingerprint(before[i]!))
    ) {
      throw new MovedError();
    }
    return { mailbox, heads: after, evidence, verifiedAt: now().toISOString() };
  }

  async function readStableSnapshot(run: Run): Promise<Snapshot> {
    for (let attempt = 1; ; attempt++) {
      try {
        return await readSnapshot(run);
      } catch (error) {
        if (!(error instanceof MovedError)) throw error;
        if (attempt === 2) {
          throw new GitHubError('GitHub kept changing during the refresh.');
        }
      }
    }
  }

  async function runRefresh(run: Run): Promise<OfficeState> {
    try {
      if (badTeam) throw new GitHubError(`The team cannot be used: ${badTeam}.`);
      const snapshot = await readStableSnapshot(run);
      run.signal.throwIfAborted();
      state = toOfficeState(state, snapshot);
    } catch (firstError) {
      await Promise.allSettled(run.openReads);
      if (!run.signal.aborted) state = failedState(run.denial ?? firstError);
    }
    return state;
  }

  return {
    current: () => state,
    rateLimit: () => rateLimit,
    refresh() {
      if (inFlight) return inFlight.answer;
      const stop = new AbortController();
      const run: Run = { signal: stop.signal, openReads: new Set(), denial: null };
      const started = {
        stop: () => stop.abort(),
        answer: runRefresh(run).finally(() => {
          if (inFlight === started) inFlight = null;
        }),
      };
      inFlight = started;
      return started.answer;
    },
    cancel() {
      inFlight?.stop();
      inFlight = null;
    },
  };
}
