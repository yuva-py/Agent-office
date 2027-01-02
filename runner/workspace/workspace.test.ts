import { chmodSync, linkSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PrivateRepository } from '../git/repository';
import { FakeHub } from '../sim/hub';
import { tempFolder } from '../testing/office';
import { changesIn, collectChanges } from './folder';
import { pathIssue } from './paths';

const rules = { allowed: ['src/**', 'docs/*.md'], allowedConfig: ['package.json'] };

describe('pathIssue', () => {
  it.each(['src/a.ts', 'src/deep/b.ts', 'docs/a.md', 'package.json'])('allows %s', (path) => {
    expect(pathIssue(path, rules)).toBeNull();
  });

  it.each([
    'README.md', 'docs/deep/a.md', 'srcs/a.ts', '/src/a.ts', 'src/../README.md', 'src//a.ts',
    'src/./a', 'src\\a', 'src/a\nb', 'src/CLAUDE.md', 'src/claude.local.md', 'src/Agents.override.md',
    'src/.claude/settings.json', 'src/.git/config', 'src/.gitattributes', 'src/.GITmodules',
    'src/.mcp.json', 'src/package.json', 'src/tsconfig.json', 'src/vite.config.ts', 'src/.env.local',
    'src/.npmrc',
  ])('refuses %s', (path) => {
    expect(pathIssue(path, rules)).not.toBeNull();
  });

  it('keeps reviewer files and instructions closed even if the run file opens everything', () => {
    const everything = { allowed: ['**'], allowedConfig: ['**'] };
    for (const path of ['tests/acceptance/T-1/a.test.ts', 'reviews/x.md', '.github/workflows/a.yml', 'AGENTS.md', 'office.config.json', 'Office.Config.json']) {
      expect(pathIssue(path, everything)).toContain('protected');
    }
  });
});

async function exported() {
  const folder = tempFolder();
  const hub = new FakeHub(folder);
  const sha = hub.commit('main', {
    'src/a.txt': 'a\r\n', 'src/b.txt': 'b', 'README.md': 'x', '.gitattributes': '* text eol=lf\n',
  });
  const git = await PrivateRepository.open(join(folder, 'private.git'), hub.path);
  await git.fetch(['main']);
  const root = join(folder, 'work');
  mkdirSync(root);
  const original = await git.export(sha, root);
  return { folder, hub, git, sha, root, original, at: (path: string) => join(root, path) };
}

describe('the builder’s folder', () => {
  it('matches its commit byte for byte, whatever the attributes say', async () => {
    const { root, original } = await exported();
    expect(await changesIn(root, original)).toEqual([]);
  });

  it('finds every kind of change', async () => {
    const { root, original, at } = await exported();
    writeFileSync(at('src/new.txt'), 'new');
    chmodSync(at('src/a.txt'), 0o755);
    rmSync(at('src/b.txt'));
    expect(
      (await collectChanges(root, original, rules)).map(({ path, content, executable }) => [path, content?.toString(), executable]),
    ).toEqual([['src/a.txt', 'a\r\n', true], ['src/b.txt', undefined, false], ['src/new.txt', 'new', false]]);
  });

  it.each<[string, (at: (path: string) => string) => void, RegExp]>([
    ['a change outside', (at) => writeFileSync(at('README.md'), 'y'), /outside the allowed/],
    ['a removal outside', (at) => rmSync(at('README.md')), /outside the allowed/],
    ['a symlink', (at) => symlinkSync('/etc/passwd', at('src/link')), /not a plain file/],
    ['a linked folder', (at) => symlinkSync('/etc', at('src/etc')), /not a plain file/],
    ['a hard link', (at) => linkSync(at('src/a.txt'), at('src/same.txt')), /linked to another/],
    ['a pipe', (at) => execFileSync('mkfifo', [at('src/pipe')]), /not a plain file/],
    ['a repository', (at) => mkdirSync(at('src/.git')), /protected/],
    ['a name that differs only in case', (at) => writeFileSync(at('src/A.txt'), ''), /upper and lower case/],
    ['a name with a line break', (at) => writeFileSync(at('src/a\nb'), ''), /unusable name/],
  ])('refuses %s', async (_, change, reason) => {
    const { root, original, at } = await exported();
    change(at);
    await expect(collectChanges(root, original, rules)).rejects.toThrow(reason);
  });

  it('removes only allowed files on request', async () => {
    const { root, original } = await exported();
    expect(await collectChanges(root, original, rules, ['src/a.txt', 'never/there'])).toMatchObject([
      { path: 'src/a.txt', content: null },
    ]);
    await expect(collectChanges(root, original, rules, ['README.md'])).rejects.toThrow('outside');
  });
});

describe('the private repository', () => {
  it('commits only the changes, on the real parent, always with the same SHA', async () => {
    const { git, sha, folder } = await exported();
    const commit = (n: number) =>
      git.commit(
        sha,
        [{ path: 'src/a.txt', content: null, executable: false }, { path: 'src/c.sh', content: Buffer.from('c'), executable: true }],
        'Message', new Date(0), join(folder, `index-${n}`),
      );
    const made = await commit(1);
    expect(await commit(2)).toBe(made);
    expect((await git.list(made)).map(({ path, mode }) => `${mode} ${path}`)).toEqual([
      '100644 .gitattributes', '100644 README.md', '100644 src/b.txt', '100755 src/c.sh',
    ]);
    expect(await git.contains(made, sha)).toBe(true);
    expect(await git.contains(sha, made)).toBe(false);
    expect(await git.diff(sha, made)).toContain('+++ b/src/c.sh');
  });

  it('keeps the SHA when the commit is published', async () => {
    const { git, sha, folder, hub } = await exported();
    const made = await git.commit(sha, [{ path: 'src/b.txt', content: Buffer.from('2'), executable: false }], 'm', new Date(0), join(folder, 'i'));
    await git.keep('refs/runs/r/build-1', made);
    expect(hub.publish(git.path, 'refs/runs/r/build-1', 'task')).toBe(made);
  });

  it('refuses a repository with symlinks', async () => {
    const { git, hub, folder } = await exported();
    const blob = hub.git(['hash-object', '-w', '--stdin'], '/etc/passwd');
    const tree = hub.git(['mktree'], `120000 blob ${blob}\tlink\n`);
    hub.move('main', hub.git(['commit-tree', tree, '-m', 'x']));
    await git.fetch(['main']);
    await expect(git.export(hub.tip('main')!, join(folder, 'other'))).rejects.toThrow('symlink');
  });
});
