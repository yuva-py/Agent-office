import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

export type FakeConclusion = 'success' | 'failure' | 'skipped' | 'neutral' | null;
/** A slug gets its own ID. No app is `null`. */
export type FakeApp = string | { id: unknown; slug?: string } | null;
/** GitHub Actions reports it, unless another app is named. */
export type FakeCheck = FakeConclusion | { conclusion: FakeConclusion; app: FakeApp; name?: unknown };

const ACTIONS = 'github-actions';
const withId = (app: FakeApp) =>
  typeof app === 'string' ? { id: app === ACTIONS ? 15368 : 999, slug: app } : app;

interface FakePr {
  branch: string;
  base: string;
  open: boolean;
  merged: boolean;
  mergeable: boolean | null;
  draft: boolean;
}

/**
 * A made-up GitHub: a real local Git repository, plus the few answers of GitHub's
 * API that the runner reads. Nothing here leaves this computer.
 */
export class FakeHub {
  readonly path: string;
  readonly prs = new Map<number, FakePr>();
  /** Results per commit and check name. `null` is still running. */
  readonly checks = new Map<string, Record<string, FakeCheck>>();
  /** Refs where the API still shows an older commit than Git does. */
  readonly lag = new Map<string, string>();
  /** Results that GitHub counts but does not list. Below zero it counts too few. */
  unlisted = 0;
  /** Set to make every API read fail. */
  offline = false;
  reads = 0;

  constructor(
    folder: string,
    readonly repo = 'example/project',
    /** Dates every commit, so that the same files always give the same SHAs. */
    private readonly date?: string,
  ) {
    this.path = join(folder, 'hub.git');
    if (!existsSync(this.path)) {
      mkdirSync(folder, { recursive: true });
      this.git(['init', '--quiet', '--bare', '--initial-branch=main', this.path]);
    }
  }

  git(args: string[], input?: string | Buffer, env: Record<string, string> = {}): string {
    const identity = { NAME: 'Yuvaraj (simulated)', EMAIL: 'simulated@example.invalid' };
    return execFileSync('git', args, {
      input: input ?? '',
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: {
        PATH: process.env.PATH,
        GIT_DIR: this.path,
        GIT_CONFIG_NOSYSTEM: '1',
        GIT_CONFIG_GLOBAL: '/dev/null',
        GIT_AUTHOR_NAME: identity.NAME,
        GIT_AUTHOR_EMAIL: identity.EMAIL,
        GIT_COMMITTER_NAME: identity.NAME,
        GIT_COMMITTER_EMAIL: identity.EMAIL,
        ...(this.date && { GIT_AUTHOR_DATE: this.date, GIT_COMMITTER_DATE: this.date }),
        ...env,
      },
    }).trim();
  }

  tip(branch: string): string | null {
    try {
      return this.git(['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`]);
    } catch {
      return null;
    }
  }

  /** Commits files to a branch. `null` removes a file. */
  commit(branch: string, files: Record<string, string | null>, message = 'Update'): string {
    const parent = this.tip(branch);
    const env = { GIT_INDEX_FILE: join(this.path, 'sim-index') };
    this.git(parent ? ['read-tree', parent] : ['read-tree', '--empty'], undefined, env);
    const lines = Object.entries(files).map(([path, content]) =>
      content === null
        ? `0 ${'0'.repeat(40)}\t${path}\n`
        : `100644 ${this.git(['hash-object', '-w', '--stdin'], content)}\t${path}\n`,
    );
    this.git(['update-index', '--index-info'], lines.join(''), env);
    const tree = this.git(['write-tree'], undefined, env);
    const sha = this.git(['commit-tree', tree, ...(parent ? ['-p', parent] : []), '-m', message]);
    this.move(branch, sha);
    return sha;
  }

  /** What a human's `git push` of an existing commit does. */
  publish(from: string, ref: string, branch: string): string {
    this.git(['fetch', '--quiet', from, ref]);
    const sha = this.git(['rev-parse', 'FETCH_HEAD']);
    this.move(branch, sha);
    return sha;
  }

  move(branch: string, sha: string): void {
    this.git(['update-ref', `refs/heads/${branch}`, sha]);
    for (const [number, pr] of this.prs) {
      if (pr.branch === branch) this.git(['update-ref', `refs/pull/${number}/head`, sha]);
    }
  }

  openPr(number: number, branch: string, more: Partial<FakePr> = {}): void {
    this.prs.set(number, {
      branch, base: 'main', open: true, merged: false, mergeable: true, draft: false, ...more,
    });
    this.move(branch, this.tip(branch)!);
  }

  /** Same shape as GitHub's answers, for the reads the office makes. */
  readonly fetch: typeof fetch = async (input) => {
    this.reads++;
    if (this.offline) throw new TypeError('offline');
    const path = new URL(String(input), 'http://hub').pathname.replace(
      new RegExp(`^/(auth/)?repos/${this.repo}`),
      '',
    );
    const answer = this.answer(path);
    if (answer === null) return new Response(null, { status: 404 });
    return typeof answer === 'string' ? new Response(answer) : Response.json(answer);
  };

  private answer(path: string): object | string | null {
    const [, kind, rest = ''] = /^\/(git\/ref\/heads|git\/trees|git\/blobs|git\/commits|pulls|commits)\/(.+)$/.exec(path) ?? [];
    switch (kind) {
      case 'git/ref/heads': {
        const branch = decodeURIComponent(rest);
        const sha = this.lag.get(`refs/heads/${branch}`) ?? this.tip(branch);
        return sha && { object: { sha } };
      }
      case 'git/trees':
        return {
          truncated: false,
          tree: this.git(['ls-tree', '-r', rest])
            .split('\n')
            .filter(Boolean)
            .map((line) => {
              const [meta = '', file] = line.split('\t');
              const [, type, sha] = meta.split(' ');
              return { path: file, type, sha };
            }),
        };
      case 'git/blobs':
        return this.git(['cat-file', 'blob', rest]);
      case 'git/commits': {
        const [name, date, ...message] = this.git(['show', '-s', '--format=%an%n%cI%n%B', rest]).split('\n');
        return { message: message.join('\n'), author: { name }, committer: { date } };
      }
      case 'pulls': {
        const pr = this.prs.get(Number(rest));
        const ref = `refs/pull/${rest}/head`;
        return (
          pr && {
            head: { sha: this.lag.get(ref) ?? this.git(['rev-parse', ref]), ref: pr.branch },
            base: { ref: pr.base },
            state: pr.open ? 'open' : 'closed',
            merged: pr.merged,
            mergeable: pr.mergeable,
            draft: pr.draft,
          }
        ) ?? null;
      }
      case 'commits': {
        const sha = rest.split('/')[0]!;
        const runs = Object.entries(this.checks.get(sha) ?? {}).map(([name, check]) => {
          const { conclusion, app, name: sent = name.split('#')[0] } =
            typeof check === 'object' && check ? check : { conclusion: check, app: ACTIONS, name: undefined };
          return {
            // A suffix allows several results under one name
            name: sent,
            conclusion,
            head_sha: sha,
            status: conclusion === null ? 'in_progress' : 'completed',
            app: withId(app),
          };
        });
        return { total_count: runs.length + this.unlisted, check_runs: runs };
      }
      default:
        return null;
    }
  }
}
