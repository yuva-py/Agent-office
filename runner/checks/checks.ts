import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import type { CheckResult } from '../core/types';
import type { PrivateRepository } from '../git/repository';
import { networkEnv, ProcessError, runProcess, tail } from '../process/run';
import type { Executor } from './sandbox';

export interface CheckCommand {
  name: string;
  /** Program and arguments. No shell reads them. */
  command: readonly string[];
}

export interface DependencyRules {
  install: readonly string[];
  /** Files that decide what gets installed. */
  inputs: readonly string[];
}

const FINDING_LENGTH = 6_000;

interface CheckContext {
  repo: PrivateRepository;
  executor: Executor;
  signal?: AbortSignal;
  timeoutMs: number;
}

/** Runs every check on its own fresh copy, so one cannot prepare the next. */
export async function runChecks(
  headSha: string,
  checks: readonly CheckCommand[],
  dependencies: string | null,
  folder: string,
  { repo, executor, signal, timeoutMs }: CheckContext,
): Promise<CheckResult & { ran: { name: string; passed: boolean }[] }> {
  const ran: { name: string; passed: boolean }[] = [];
  const findings: string[] = [];
  for (const [i, { name, command }] of checks.entries()) {
    const scratch = join(folder, String(i + 1));
    const copy = join(scratch, 'candidate');
    // Checks change nothing that lasts, so a repeat starts over
    await rm(scratch, { recursive: true, force: true });
    await mkdir(copy, { recursive: true });
    await repo.export(headSha, copy);
    const problem = await runCheck();
    ran.push({ name, passed: problem === null });
    if (problem !== null) findings.push(`Check "${name}" ${problem}`);
    await rm(copy, { recursive: true, force: true });

    async function runCheck(): Promise<string | null> {
      const wrapped = await executor.wrap(command, { folder: copy, dependencies, scratch });
      try {
        const { exitCode, stdout, stderr } = await runProcess({
          ...wrapped,
          timeoutMs,
          signal,
          stdoutFile: join(scratch, 'stdout.txt'),
          stderrFile: join(scratch, 'stderr.txt'),
        });
        if (exitCode === 0) return null;
        // Trouble with the sandbox is not the builder's to fix
        if (executor.isolated && stderr.startsWith('bwrap: ')) {
          throw new SandboxError(tail(stderr, 300));
        }
        const how = exitCode === null ? 'was killed' : `failed with exit code ${exitCode}`;
        return `${how}:\n${tail(`${stdout}\n${stderr}`, FINDING_LENGTH)}`;
      } catch (error) {
        if (error instanceof ProcessError && /took longer|too much output/.test(error.message)) {
          return `did not finish: ${error.message}`;
        }
        throw error;
      }
    }
  }
  return { state: findings.length > 0 ? 'fail' : 'pass', findings, ran };
}

export class SandboxError extends Error {}

/**
 * Installs the dependencies of a trusted commit once and reuses them.
 * A candidate never decides what is installed.
 */
export async function prepareDependencies(
  baseSha: string,
  rules: DependencyRules | null,
  cache: string,
  { repo, signal, timeoutMs }: Omit<CheckContext, 'executor'>,
): Promise<string | null> {
  if (!rules) return null;
  const blobs = await Promise.all(rules.inputs.map((path) => repo.blobAt(baseSha, path)));
  const key = createHash('sha256')
    .update(JSON.stringify([rules, blobs, process.version, process.arch]))
    .digest('hex')
    .slice(0, 24);
  const target = join(cache, key);
  const ready = join(target, 'node_modules');
  if (existsSync(ready)) return ready;

  const building = `${target}.partial`;
  await rm(building, { recursive: true, force: true });
  await mkdir(join(building, 'home'), { recursive: true });
  const source = join(building, 'source');
  await mkdir(source);
  await repo.export(baseSha, source);
  const [command, ...args] = rules.install;
  const { exitCode, stdout, stderr } = await runProcess({
    command: command!,
    args,
    cwd: source,
    env: { ...networkEnv(), HOME: join(building, 'home') },
    timeoutMs,
    signal,
    stdoutFile: join(building, 'stdout.txt'),
    stderrFile: join(building, 'stderr.txt'),
  });
  if (exitCode !== 0) {
    throw new ProcessError(`installing dependencies failed: ${tail(stderr || stdout, 500)}`);
  }
  await rm(target, { recursive: true, force: true });
  await mkdir(target);
  // Renaming is the last step, so a cut-off install is never mistaken for a whole one
  await rename(join(source, 'node_modules'), ready);
  await rm(building, { recursive: true, force: true });
  return ready;
}

