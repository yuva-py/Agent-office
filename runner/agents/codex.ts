import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isObject } from '../core/read';
import { networkEnv, pickEnv } from '../process/run';
import { ask, findProgram } from './programs';
import { AnswerError, readLines } from './types';
import type { AgentAdapter } from './types';

const KEYS = ['CODEX_API_KEY', 'OPENAI_API_KEY'];
const PROFILE = 'agent-office-review';

/** Codex starts itself again inside its sandbox, so it must be able to read itself. */
function ownFiles(): string {
  const program = findProgram('codex');
  if (!program) throw new Error('Codex is not installed');
  const packages = '/node_modules/@openai/';
  const at = program.lastIndexOf(packages);
  return at === -1 ? program : program.slice(0, at + packages.length - 1);
}

/**
 * Settings that let commands read the folder and public system files, and nothing
 * else. Codex drops this profile without a word if `--sandbox` is passed, or if the
 * user's own configuration names a sandbox mode, so neither may ever happen here.
 */
export function reviewProfile(): string[] {
  const files =
    `{":minimal"="read",${JSON.stringify(ownFiles())}="read",` +
    '":workspace_roots"={"."="read"}}';
  return [
    '-c', `default_permissions=${JSON.stringify(PROFILE)}`,
    '-c', `permissions.${PROFILE}.filesystem=${files}`,
  ];
}

/** Codex as the reviewer, held to one folder by the operating system. */
export const codex: AgentAdapter = {
  id: 'codex',
  label: 'Codex',
  provider: 'openai',
  role: 'reviewer',
  simulated: false,

  async command({ scratch, schema, model, allowApiKey, standIn }) {
    const schemaFile = join(scratch, 'answer-schema.json');
    await writeFile(schemaFile, JSON.stringify(schema));
    return {
      command: 'codex',
      args: [
        'exec',
        '--json',
        '--ephemeral',
        '--skip-git-repo-check',
        '--ignore-user-config',
        '--ignore-rules',
        '--web-search', 'disabled',
        '--no-subagents',
        '--output-schema', schemaFile,
        ...reviewProfile(),
        '-c', 'approval_policy="never"',
        // Files in the candidate must not instruct their own reviewer
        '-c', 'project_doc_max_bytes=0',
        ...(standIn
          ? [
              '-m', 'stand-in',
              '-c', 'model_provider="stand-in"',
              '-c', `model_providers.stand-in={name="stand-in",base_url="${standIn.url}/v1",wire_api="responses"}`,
            ]
          : model
            ? ['-m', model]
            : []),
        '-',
      ],
      env: standIn
        ? { ...pickEnv(['PATH']), HOME: standIn.home, CODEX_HOME: standIn.home }
        : { ...networkEnv(), ...pickEnv(['CODEX_HOME', ...(allowApiKey ? KEYS : [])]) },
    };
  },

  read(stdout) {
    const events = readLines(stdout);
    const done = events.at(-1);
    const thread = events.find(({ type }) => type === 'thread.started')?.thread_id;
    if (typeof thread !== 'string' || done?.type !== 'turn.completed') {
      // Codex also reports errors it recovers from, so only the ending counts
      const problem = events.findLast(({ type }) => type === 'turn.failed' || type === 'error');
      const detail = isObject(problem?.error) ? problem.error.message : problem?.message;
      throw new AnswerError(
        detail ? `it reported: ${String(detail).slice(0, 300)}` : 'it ended without completing its turn',
      );
    }
    const last = events
      .map(({ type, item }) => (type === 'item.completed' && isObject(item) ? item : null))
      .filter((item) => item?.type === 'agent_message')
      .at(-1);
    let answer: unknown;
    try {
      answer = JSON.parse(String(last?.text));
    } catch {
      throw new AnswerError('its answer is not JSON');
    }
    return { sessionId: thread, answer, usage: { tokens: done.usage } };
  },

  async inspect() {
    const program = findProgram('codex');
    if (!program) return { ok: false, problem: 'Codex is not installed' };
    const env = { ...networkEnv(), ...pickEnv(['CODEX_HOME']) };
    const [version, status] = await Promise.all([
      ask(program, ['--version'], env),
      ask(program, ['login', 'status'], env),
    ]);
    if (!version.ok) return { ok: false, problem: 'Codex does not start' };
    return {
      ok: true,
      version: version.text,
      program,
      signedIn: status.ok,
      signIn: status.ok ? status.text : 'not signed in',
      apiKeyPresent: KEYS.some((name) => Boolean(process.env[name])),
    };
  },
};
