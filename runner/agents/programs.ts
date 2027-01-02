import { execFile } from 'node:child_process';
import { accessSync, constants, realpathSync } from 'node:fs';
import { delimiter, join } from 'node:path';

/** The real file behind a command name, or null when it is not installed. */
export function findProgram(name: string): string | null {
  for (const folder of (process.env.PATH ?? '').split(delimiter)) {
    try {
      const path = join(folder, name);
      accessSync(path, constants.X_OK);
      return realpathSync(path);
    } catch {
      // not in this folder
    }
  }
  return null;
}

/** Output of a short question to a program, whatever its exit code. */
export function ask(
  program: string,
  args: readonly string[],
  env: Record<string, string>,
): Promise<{ ok: boolean; text: string }> {
  return new Promise((resolve) => {
    execFile(program, [...args], { env, timeout: 30_000 }, (error, stdout, stderr) => {
      resolve({ ok: !error, text: (stdout.trim() || stderr).trim() });
    });
  });
}
