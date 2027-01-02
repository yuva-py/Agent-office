import { spawn } from 'node:child_process';
import { closeSync, openSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { InterruptedError } from '../core/cycle';

export interface ProcessSpec {
  command: string;
  args: readonly string[];
  cwd: string;
  /** The complete environment. Nothing is inherited. */
  env: Record<string, string>;
  input?: string;
  timeoutMs: number;
  signal?: AbortSignal;
  /** Written directly by the child, so its output survives a crash of the runner. */
  stdoutFile: string;
  stderrFile: string;
  /** Told who was started, so a later run can see whether it still lives. */
  processFile?: string;
  maxOutputBytes?: number;
}

export interface ProcessResult {
  exitCode: number | null;
  stdout: string;
  stderr: string;
}

/** The process did not end by itself with a usable result. */
export class ProcessError extends Error {}

const GRACE_MS = 3_000;
const WATCH_MS = 250;
const MAX_OUTPUT = 64 * 1024 * 1024;

const BASIC = ['PATH', 'HOME', 'USER', 'LOGNAME', 'LANG', 'LC_ALL', 'TZ'];
const NETWORK = [
  'HTTP_PROXY', 'HTTPS_PROXY', 'NO_PROXY', 'http_proxy', 'https_proxy', 'no_proxy',
  'SSL_CERT_FILE', 'SSL_CERT_DIR', 'NODE_EXTRA_CA_CERTS', 'GIT_SSL_CAINFO',
];

/** The listed variables only. Keys, tokens and session details stay behind. */
export function pickEnv(
  names: readonly string[],
  from: NodeJS.ProcessEnv = process.env,
): Record<string, string> {
  return Object.fromEntries(
    names.flatMap((name) => {
      const value = from[name];
      return value === undefined ? [] : [[name, value]];
    }),
  );
}

/** What a program needs that talks to its own service. */
export const networkEnv = (from?: NodeJS.ProcessEnv) => pickEnv([...BASIC, ...NETWORK], from);

/** When a process started, in clock ticks since boot. Tells reused numbers apart. */
function startTime(pid: number): string | null {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
    const fields = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
    // A dead process that nobody collected yet does no more work
    return fields[0] === 'Z' ? null : (fields[19] ?? null);
  } catch {
    return null;
  }
}

/** Whether the process recorded in a file is still at work. */
export function isStillRunning(processFile: string): boolean {
  const { pid, started } = JSON.parse(readFileSync(processFile, 'utf8')) as {
    pid: number;
    started: string | null;
  };
  return started !== null && startTime(pid) === started;
}

/** Runs one program in its own process group and never leaves any of it behind. */
export function runProcess(spec: ProcessSpec): Promise<ProcessResult> {
  const { signal, timeoutMs, maxOutputBytes = MAX_OUTPUT } = spec;
  if (signal?.aborted) return Promise.reject(new InterruptedError('you stopped it'));
  const out = openSync(spec.stdoutFile, 'wx', 0o600);
  const err = openSync(spec.stderrFile, 'wx', 0o600);

  return new Promise((resolve, reject) => {
    const child = spawn(spec.command, [...spec.args], {
      cwd: spec.cwd,
      env: spec.env,
      stdio: ['pipe', out, err],
      detached: true,
    });
    closeSync(out);
    closeSync(err);

    let ending: Error | null = null;
    let force: NodeJS.Timeout | undefined;
    const killGroup = (how: NodeJS.Signals) => {
      try {
        if (child.pid) process.kill(-child.pid, how);
      } catch {
        // already gone
      }
    };
    const stop = (why: Error) => {
      if (ending) return;
      ending = why;
      killGroup('SIGTERM');
      force = setTimeout(() => killGroup('SIGKILL'), GRACE_MS);
    };
    const onAbort = () => stop(new InterruptedError('you stopped it'));
    const timer = setTimeout(
      () => stop(new ProcessError(`it took longer than ${Math.round(timeoutMs / 1000)}s`)),
      timeoutMs,
    );
    const watch = setInterval(() => {
      if (size(spec.stdoutFile) + size(spec.stderrFile) > maxOutputBytes) {
        stop(new ProcessError('it wrote far too much output'));
      }
    }, WATCH_MS);
    const finish = () => {
      clearTimeout(timer);
      clearTimeout(force);
      clearInterval(watch);
      signal?.removeEventListener('abort', onAbort);
      // Helpers the program left running in its group
      killGroup('SIGKILL');
    };

    signal?.addEventListener('abort', onAbort);
    child.stdin!.on('error', () => {
      // A program may end without reading its input. Its exit tells the story
    });
    child.stdin!.end(spec.input ?? '');
    child.once('error', (error: NodeJS.ErrnoException) => {
      finish();
      reject(
        new ProcessError(
          error.code === 'ENOENT'
            ? `${spec.command} was not found`
            : `${spec.command} could not be started (${error.code})`,
        ),
      );
    });
    if (child.pid && spec.processFile) {
      const started = startTime(child.pid);
      writeFileSync(spec.processFile, JSON.stringify({ pid: child.pid, started }));
    }
    child.once('exit', (exitCode) => {
      finish();
      if (ending) return reject(ending);
      resolve({
        exitCode,
        stdout: readFileSync(spec.stdoutFile, 'utf8'),
        stderr: readFileSync(spec.stderrFile, 'utf8'),
      });
    });
  });
}

function size(path: string): number {
  return statSync(path, { throwIfNoEntry: false })?.size ?? 0;
}

/** The end of a long text, which is where programs say what went wrong. */
export function tail(text: string, max: number): string {
  // Colours and other control codes would only confuse a reader
  const plain = text.replace(/\u001b\[[0-9;?]*[A-Za-z]/g, '').trim();
  return plain.length > max ? `…${plain.slice(-max)}` : plain;
}
