import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { chmod, mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { networkEnv } from '../process/run';

export interface TreeEntry {
  mode: string;
  sha: string;
  path: string;
}

export interface FileChange {
  path: string;
  /** Null removes the file. */
  content: Buffer | null;
  executable: boolean;
}

interface GitOptions {
  input?: string | Buffer;
  env?: Record<string, string>;
}

const AUTHOR = { name: 'Agent Office runner', email: 'runner@agent-office.invalid' };
// A planted hook, monitor or attribute must never run or change anything
const SAFE = ['-c', 'core.hooksPath=/dev/null', '-c', 'core.fsmonitor=false'];
const MAX_BUFFER = 512 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 120_000;

export class GitError extends Error {}

/** The runner's own bare repository. No agent ever sees it. */
export class PrivateRepository {
  private constructor(
    readonly path: string,
    private readonly remote: string,
    private readonly token: string | undefined,
  ) {}

  static async open(
    path: string,
    remote: string,
    token?: string,
  ): Promise<PrivateRepository> {
    const repo = new PrivateRepository(path, remote, token);
    if (!existsSync(join(path, 'HEAD'))) {
      await mkdir(path, { recursive: true, mode: 0o700 });
      await repo.git(['init', '--quiet', '--bare', path]);
    }
    return repo;
  }

  private git(args: readonly string[], options: GitOptions = {}): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      const child = execFile(
        'git',
        [...SAFE, ...args],
        {
          encoding: 'buffer',
          maxBuffer: MAX_BUFFER,
          timeout: FETCH_TIMEOUT_MS,
          env: {
            ...networkEnv(),
            GIT_DIR: this.path,
            GIT_CONFIG_NOSYSTEM: '1',
            GIT_CONFIG_GLOBAL: '/dev/null',
            GIT_TERMINAL_PROMPT: '0',
            LC_ALL: 'C',
            ...options.env,
          },
        },
        (error, stdout, stderr) => {
          if (!error) return resolve(stdout);
          const detail = stderr.toString('utf8').trim().split('\n').at(-1);
          reject(new GitError(`git ${args[0]} failed${detail ? `: ${detail}` : ''}`));
        },
      );
      child.stdin!.on('error', () => {
        // git may refuse before reading. Its exit says why
      });
      child.stdin!.end(options.input ?? '');
    });
  }

  private async text(args: readonly string[], options?: GitOptions): Promise<string> {
    return (await this.git(args, options)).toString('utf8').trim();
  }

  /** The token travels in the environment, where other users cannot read it. */
  private remoteEnv(): Record<string, string> {
    if (!this.token) return {};
    const basic = Buffer.from(`x-access-token:${this.token}`).toString('base64');
    return {
      GIT_CONFIG_COUNT: '1',
      GIT_CONFIG_KEY_0: 'http.https://github.com/.extraHeader',
      GIT_CONFIG_VALUE_0: `Authorization: Basic ${basic}`,
    };
  }

  /** Current commits of remote branches. A missing branch is left out. */
  async remoteTips(branches: readonly string[]): Promise<Map<string, string>> {
    const refs = branches.map((branch) => `refs/heads/${branch}`);
    const listing = await this.text(['ls-remote', this.remote, ...refs], {
      env: this.remoteEnv(),
    });
    return new Map(
      listing
        .split('\n')
        .filter(Boolean)
        .map((line) => line.split('\t') as [string, string])
        .filter(([, ref]) => refs.includes(ref))
        .map(([sha, ref]) => [ref.slice('refs/heads/'.length), sha]),
    );
  }

  /** Copies branches and, if named, a PR's head into this repository. */
  async fetch(branches: readonly string[], pr: number | null = null): Promise<void> {
    const specs = branches.map((branch) => `+refs/heads/${branch}:refs/remote/${branch}`);
    if (pr !== null) specs.push(`+refs/pull/${pr}/head:refs/remote-pr/${pr}`);
    await this.git(
      ['fetch', '--quiet', '--no-tags', '--no-write-fetch-head', this.remote, ...specs],
      { env: this.remoteEnv() },
    );
  }

  async has(sha: string): Promise<boolean> {
    return this.git(['cat-file', '-e', `${sha}^{commit}`]).then(
      () => true,
      () => false,
    );
  }

  async contains(commit: string, ancestor: string): Promise<boolean> {
    // Anything but a clear yes counts as no
    return this.git(['merge-base', '--is-ancestor', ancestor, commit]).then(
      () => true,
      () => false,
    );
  }

  /** The blob at a path, or null when the commit has no file there. */
  async blobAt(commit: string, path: string): Promise<string | null> {
    const entry = (await this.list(commit, path)).find((item) => item.path === path);
    return entry?.mode.startsWith('100') ? entry.sha : null;
  }

  async readBlob(sha: string): Promise<string> {
    return (await this.git(['cat-file', 'blob', sha])).toString('utf8');
  }

  /** Every commit that changed a path, newest first. */
  async commitsTouching(tip: string, path: string): Promise<string[]> {
    const list = await this.text(['rev-list', '--full-history', tip, '--', path]);
    return list.split('\n').filter(Boolean);
  }

  async list(commit: string, path?: string): Promise<TreeEntry[]> {
    const args = ['ls-tree', '-r', '-z', '--full-tree', commit];
    const listing = await this.git(path ? [...args, '--', path] : args);
    return listing
      .toString('utf8')
      .split('\0')
      .filter(Boolean)
      .map((line) => {
        const [meta = '', file = ''] = line.split('\t');
        const [mode = '', , sha = ''] = meta.split(' ');
        return { mode, sha, path: file };
      });
  }

  /**
   * Writes a commit's files byte for byte into an empty folder, without `.git`.
   * Git's own checkout would apply rules that the files themselves can set.
   */
  async export(commit: string, folder: string): Promise<TreeEntry[]> {
    const entries = await this.list(commit);
    const unusual = entries.find(({ mode }) => mode !== '100644' && mode !== '100755');
    if (unusual) {
      throw new GitError(
        `${unusual.path} is a symlink or submodule, which the runner does not support yet`,
      );
    }
    const packed = await this.git(['cat-file', '--batch'], {
      input: entries.map(({ sha }) => `${sha}\n`).join(''),
    });
    let at = 0;
    for (const { path, mode } of entries) {
      const headerEnd = packed.indexOf(0x0a, at);
      const length = Number(packed.toString('latin1', at, headerEnd).split(' ')[2]);
      if (!Number.isSafeInteger(length)) throw new GitError(`${path} could not be read`);
      const target = join(folder, path);
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, packed.subarray(headerEnd + 1, headerEnd + 1 + length), {
        flag: 'wx',
      });
      if (mode === '100755') await chmod(target, 0o755);
      at = headerEnd + 1 + length + 1;
    }
    return entries;
  }

  /**
   * Commits changes on top of a parent. The same input always gives the same SHA,
   * so an interrupted commit can simply be made again.
   */
  async commit(
    parent: string,
    changes: readonly FileChange[],
    message: string,
    at: Date,
    indexFile: string,
  ): Promise<string> {
    const env = { GIT_INDEX_FILE: indexFile };
    await this.git(['read-tree', parent], { env });
    const lines: string[] = [];
    for (const { path, content, executable } of changes) {
      const sha = content
        ? await this.text(['hash-object', '-w', '--stdin'], { input: content })
        : '0'.repeat(40);
      lines.push(`${content ? (executable ? '100755' : '100644') : '0'} ${sha}\t${path}\0`);
    }
    await this.git(['update-index', '-z', '--index-info'], { env, input: lines.join('') });
    const tree = await this.text(['write-tree'], { env });
    const date = `@${Math.floor(at.getTime() / 1000)} +0000`;
    return this.text(['commit-tree', tree, '-p', parent, '-F', '-'], {
      input: message,
      env: {
        GIT_AUTHOR_NAME: AUTHOR.name,
        GIT_AUTHOR_EMAIL: AUTHOR.email,
        GIT_AUTHOR_DATE: date,
        GIT_COMMITTER_NAME: AUTHOR.name,
        GIT_COMMITTER_EMAIL: AUTHOR.email,
        GIT_COMMITTER_DATE: date,
      },
    });
  }

  /** Gives a candidate a name, so it is kept and can be fetched. */
  async keep(ref: string, sha: string): Promise<void> {
    await this.git(['update-ref', ref, sha]);
  }

  async diff(from: string, to: string): Promise<string> {
    const args = ['diff', '--no-ext-diff', '--no-textconv', '--no-color', from, to];
    return (await this.git(args)).toString('utf8');
  }
}
