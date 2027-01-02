import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, realpathSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, sep } from 'node:path';
import { pickEnv } from '../process/run';

/** How a check command is started. The report says which kind was used. */
export interface Executor {
  isolated: boolean;
  wrap(
    command: readonly string[],
    place: { folder: string; dependencies: string | null; scratch: string },
  ): Promise<{ command: string; args: string[]; cwd: string; env: Record<string, string> }>;
}

const INSIDE_HOME = '/home/check';
const WORK = '/work';
// Public system files that common tools expect. Nothing personal is in them.
const SYSTEM_FILES = [
  '/etc/ssl/certs',
  '/etc/pki/tls/certs',
  '/etc/alternatives',
  '/etc/ld.so.cache',
  '/etc/nsswitch.conf',
];

/** The folder that holds Node itself, unless it is a system one. */
function nodeRoot(): string | null {
  const root = dirname(dirname(realpathSync(process.execPath)));
  return root === '/usr' || root.startsWith('/usr/') ? null : root;
}

/** The installed version, or null when bubblewrap is missing. */
export function bubblewrapVersion(): string | null {
  try {
    return execFileSync('bwrap', ['--version'], { encoding: 'utf8' }).trim();
  } catch {
    return null;
  }
}

/**
 * Runs checks with bubblewrap: no network, no other processes, and no files
 * except the system's programs, Node, the dependencies and the candidate.
 */
export const bubblewrap: Executor = {
  isolated: true,
  async wrap(command, { folder, dependencies, scratch }) {
    const etc = join(scratch, 'etc');
    await mkdir(etc, { recursive: true });
    await writeFile(join(etc, 'hosts'), '127.0.0.1 localhost\n::1 localhost\n');
    await writeFile(join(etc, 'passwd'), `check:x:${process.getuid!()}:${process.getgid!()}::${INSIDE_HOME}:/bin/sh\n`);
    const node = nodeRoot();
    const args = [
      '--unshare-all', '--die-with-parent', '--new-session', '--clearenv',
      '--setenv', 'PATH', `${node ? `${node}/bin:` : ''}/usr/bin:/bin`,
      '--setenv', 'HOME', INSIDE_HOME,
      '--setenv', 'LANG', 'C.UTF-8',
      '--setenv', 'CI', '1',
      '--proc', '/proc', '--dev', '/dev', '--tmpfs', '/tmp', '--tmpfs', INSIDE_HOME,
      '--ro-bind', join(etc, 'hosts'), '/etc/hosts',
      '--ro-bind', join(etc, 'passwd'), '/etc/passwd',
      ...SYSTEM_FILES.flatMap((path) => ['--ro-bind-try', path, path]),
      '--ro-bind', '/usr', '/usr',
      ...['bin', 'sbin', 'lib', 'lib64'].flatMap((name) =>
        existsSync(`/${name}`) ? ['--symlink', `usr/${name}`, `/${name}`] : [],
      ),
      ...(node ? ['--ro-bind', node, node] : []),
      '--bind', folder, WORK,
      ...(dependencies ? bindDependencies(dependencies) : []),
      '--chdir', WORK, '--', ...command,
    ];
    return { command: 'bwrap', args, cwd: scratch, env: pickEnv(['PATH']) };
  },
};

/** Each package is read-only, but tools may keep a cache next to them. */
function bindDependencies(folder: string): string[] {
  const inside = `${WORK}/node_modules`;
  return [
    '--tmpfs', inside,
    ...readdirSync(folder)
      .filter((name) => !name.startsWith('.vite'))
      .flatMap((name) => ['--ro-bind', join(folder, name), `${inside}/${name}`]),
  ];
}

/**
 * For a repository Yuvaraj trusts, and only on request. The checks run as the
 * user: this hides keys in the environment and nothing else.
 */
export const unsandboxed: Executor = {
  isolated: false,
  async wrap([program, ...args], { folder, dependencies, scratch }) {
    const home = join(scratch, 'home');
    await mkdir(home, { recursive: true });
    if (dependencies) {
      const { symlink } = await import('node:fs/promises');
      await symlink(dependencies, join(folder, 'node_modules'));
    }
    const path = [dirname(process.execPath), process.env.PATH].join(':');
    return {
      command: program!,
      args,
      cwd: folder,
      env: { ...pickEnv(['LANG', 'TZ']), PATH: path, HOME: home, TMPDIR: scratch, CI: '1' },
    };
  },
};

/** Whether a path lies on a Windows drive, where Linux permissions mean little. */
export function isWindowsDrive(path: string): boolean {
  return /^\/mnt\/[a-z](\/|$)/i.test(path + (path.endsWith(sep) ? '' : sep));
}
