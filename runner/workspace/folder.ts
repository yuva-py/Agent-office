import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { open, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { FileChange, TreeEntry } from '../git/repository';
import { isPlainPath, pathIssue } from './paths';
import type { PathRules } from './paths';

/** The folder holds something a builder must not produce. */
export class BoundaryError extends Error {}

const MAX_FILE = 20 * 1024 * 1024;
const MAX_FILES = 50_000;

interface FoundFile {
  path: string;
  content: Buffer;
  executable: boolean;
}

/** Reads every file, and refuses anything that is not a plain file or folder. */
async function* walk(root: string, prefix = ''): AsyncGenerator<FoundFile> {
  const entries = await readdir(join(root, prefix), {
    withFileTypes: true,
    encoding: 'buffer',
  });
  for (const entry of entries) {
    const name = entry.name.toString('utf8');
    const path = prefix + name;
    if (!Buffer.from(name).equals(entry.name) || !isPlainPath(path)) {
      throw new BoundaryError(`${JSON.stringify(path)} has an unusable name`);
    }
    if (entry.isDirectory()) {
      // An empty one would leave no trace in the commit
      if (name.toLowerCase() === '.git') throw new BoundaryError(`${path} is protected`);
      yield* walk(root, `${path}/`);
    } else if (entry.isFile()) {
      yield await readPlainFile(root, path);
    } else {
      throw new BoundaryError(`${path} is not a plain file`);
    }
  }
}

async function readPlainFile(root: string, path: string): Promise<FoundFile> {
  // The checks below are on the opened file, so it cannot be swapped in between
  const file = await open(join(root, path), constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const stat = await file.stat();
    if (!stat.isFile()) throw new BoundaryError(`${path} is not a plain file`);
    if (stat.nlink !== 1) throw new BoundaryError(`${path} is linked to another file`);
    if (stat.size > MAX_FILE) throw new BoundaryError(`${path} is too large`);
    return {
      path,
      content: await file.readFile(),
      executable: (stat.mode & 0o111) !== 0,
    };
  } finally {
    await file.close();
  }
}

function blobSha(content: Buffer): string {
  return createHash('sha1').update(`blob ${content.length}\0`).update(content).digest('hex');
}

/** Every difference between a folder and the commit it was exported from. */
export async function changesIn(
  root: string,
  original: readonly TreeEntry[],
): Promise<FileChange[]> {
  const missing = new Map(original.map((entry) => [entry.path, entry]));
  const spelling = new Map<string, string>();
  const changes: FileChange[] = [];
  let count = 0;
  for await (const { path, content, executable } of walk(root)) {
    if (++count > MAX_FILES) throw new BoundaryError('The folder has too many files');
    const twin = spelling.get(path.toLowerCase());
    if (twin) throw new BoundaryError(`${path} and ${twin} differ only in upper and lower case`);
    spelling.set(path.toLowerCase(), path);
    const before = missing.get(path);
    missing.delete(path);
    const same =
      before?.sha === blobSha(content) && (before.mode === '100755') === executable;
    if (!same) changes.push({ path, content, executable });
  }
  for (const path of missing.keys()) {
    changes.push({ path, content: null, executable: false });
  }
  return changes.sort((a, b) => (a.path < b.path ? -1 : 1));
}

/** The builder's changes, or a BoundaryError that names every path out of bounds. */
export async function collectChanges(
  root: string,
  original: readonly TreeEntry[],
  rules: PathRules,
  deletePaths: readonly string[] = [],
): Promise<FileChange[]> {
  const changes = await changesIn(root, original);
  for (const path of deletePaths) {
    // A builder without a shell can only ask for a file to be removed
    if (!original.some((entry) => entry.path === path)) continue;
    const change = { path, content: null, executable: false };
    const at = changes.findIndex((item) => item.path === path);
    if (at === -1) changes.push(change);
    else changes[at] = change;
  }
  const issues = changes.flatMap(({ path }) => pathIssue(path, rules) ?? []);
  if (issues.length > 0) {
    throw new BoundaryError(`The builder left its boundaries: ${issues.join('; ')}`);
  }
  return changes;
}
