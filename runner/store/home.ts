import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, realpathSync } from 'node:fs';
import { createServer } from 'node:net';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { RunEvent } from '../core/types';
import { syncFolder } from './durable';
import { DamagedLogError, readJournal } from './journal';

/** Where the runner keeps everything, away from any repository. */
export function defaultHome(env: NodeJS.ProcessEnv = process.env): string {
  return env.AGENT_OFFICE_HOME || join(homedir(), '.agent-office');
}

export function places(home: string) {
  const runs = join(home, 'runs');
  return {
    runs,
    doctor: join(home, 'doctor.json'),
    dependencies: join(home, 'dependencies'),
    repository: (repo: string) => join(home, 'repos', `${repo.replace('/', '__')}.git`),
    run: (id: string) => join(runs, id),
    journal: (id: string) => join(runs, id, 'journal.jsonl'),
  };
}

export class BusyError extends Error {}

/** A leading zero byte makes this a name in the kernel instead of a file. */
export function lockName(home: string): string {
  const key = createHash('sha256').update(realpathSync(home)).digest('hex').slice(0, 32);
  return `\0agent-office-${process.getuid!()}-${key}`;
}

/**
 * Lets one command work at a time. The kernel holds the lock and drops it when the
 * process ends, however it ends, so a crash leaves nothing to clean up or to guess.
 */
export async function lockHome(home: string): Promise<() => Promise<void>> {
  if (process.platform !== 'linux') {
    throw new Error('The runner works on Linux and WSL only, for now.');
  }
  mkdirSync(home, { recursive: true, mode: 0o700 });
  const server = createServer((socket) => socket.destroy());
  await new Promise<void>((resolve, reject) => {
    server.once('error', (error: NodeJS.ErrnoException) =>
      reject(
        error.code === 'EADDRINUSE'
          ? new BusyError('Another runner command is working right now. Nothing was started.')
          : error,
      ),
    );
    server.listen(lockName(home), resolve);
  });
  return () => new Promise((resolve) => server.close(() => resolve()));
}

export interface KnownRun {
  id: string;
  /** Null when the log cannot be read. */
  events: readonly RunEvent[] | null;
}

export function listRuns(home: string): KnownRun[] {
  const { runs, journal } = places(home);
  if (!existsSync(runs)) return [];
  return readdirSync(runs)
    .filter((id) => existsSync(journal(id)))
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
    .map((id) => {
      try {
        return { id, events: readJournal(journal(id)) };
      } catch (error) {
        if (error instanceof DamagedLogError) return { id, events: null };
        throw error;
      }
    });
}

/** Creates the folder for a new run and returns its ID. Needs the lock. */
export function createRunFolder(home: string, task: string): string {
  const { runs } = places(home);
  mkdirSync(runs, { recursive: true, mode: 0o700 });
  for (let n = 1; ; n++) {
    const id = `${task}-run-${n}`;
    if (existsSync(join(runs, id))) continue;
    mkdirSync(join(runs, id), { mode: 0o700 });
    syncFolder(runs);
    return id;
  }
}
