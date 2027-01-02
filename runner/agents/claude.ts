import { isObject } from '../core/read';
import { networkEnv, pickEnv } from '../process/run';
import { ask, findProgram } from './programs';
import { AnswerError, readLines } from './types';
import type { AgentAdapter } from './types';

const KEY = 'ANTHROPIC_API_KEY';
const TOOLS = 'Read,Edit,Write,Glob,Grep';

/**
 * Claude Code as the builder. `--restricted` keeps its file tools inside the
 * folder and ignores the repository's own settings. That is Claude Code's rule,
 * not the operating system's, so the runner checks the folder afterwards.
 */
export const claudeCode: AgentAdapter = {
  id: 'claude-code',
  label: 'Claude Code',
  provider: 'anthropic',
  role: 'builder',
  simulated: false,

  async command({ sessionId, schema, model, maxBudgetUsd, allowApiKey, standIn }) {
    return {
      command: 'claude',
      args: [
        '-p',
        '--restricted',
        '--strict-mcp-config',
        '--disable-slash-commands',
        '--permission-mode', 'acceptEdits',
        '--permission-prompts', 'none',
        '--tools', TOOLS,
        '--no-session-persistence',
        '--session-id', sessionId,
        '--output-format', 'stream-json', '--verbose',
        '--json-schema', JSON.stringify(schema),
        ...(model ? ['--model', model] : []),
        ...(maxBudgetUsd ? ['--max-budget-usd', String(maxBudgetUsd)] : []),
      ],
      env: standIn
        ? {
            ...pickEnv(['PATH']),
            HOME: standIn.home,
            CLAUDE_CONFIG_DIR: standIn.home,
            ANTHROPIC_BASE_URL: standIn.url,
            [KEY]: 'stand-in',
            CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
          }
        : {
            ...networkEnv(),
            ...pickEnv(['CLAUDE_CONFIG_DIR', ...(allowApiKey ? [KEY] : [])]),
          },
    };
  },

  read(stdout, sessionId) {
    const result = readLines(stdout).at(-1);
    if (result?.type !== 'result') throw new AnswerError('it ended without a result');
    if (result.subtype !== 'success' || result.is_error !== false) {
      const detail = typeof result.result === 'string' ? `: ${result.result.slice(0, 300)}` : '';
      throw new AnswerError(`it reported ${String(result.subtype)}${detail}`);
    }
    if (result.session_id !== sessionId) {
      throw new AnswerError('the result belongs to another session');
    }
    if (!isObject(result.structured_output)) {
      throw new AnswerError('it gave no structured answer');
    }
    return {
      sessionId,
      answer: result.structured_output,
      usage: { tokens: result.usage, estimatedUsd: result.total_cost_usd, turns: result.num_turns },
    };
  },

  async inspect() {
    const program = findProgram('claude');
    if (!program) return { ok: false, problem: 'Claude Code is not installed' };
    const env = { ...networkEnv(), ...pickEnv(['CLAUDE_CONFIG_DIR']) };
    const [version, status] = await Promise.all([
      ask(program, ['--version'], env),
      ask(program, ['auth', 'status'], env),
    ]);
    if (!version.ok) return { ok: false, problem: 'Claude Code does not start' };
    let signIn: Record<string, unknown> = {};
    try {
      signIn = JSON.parse(status.text) as Record<string, unknown>;
    } catch {
      // an older version, or not signed in
    }
    const signedIn = signIn.loggedIn === true;
    const plan = typeof signIn.subscriptionType === 'string' ? `, ${signIn.subscriptionType} plan` : '';
    return {
      ok: true,
      version: version.text,
      program,
      signedIn,
      signIn: signedIn ? `${String(signIn.authMethod)}${plan}` : 'not signed in',
      apiKeyPresent: Boolean(process.env[KEY]),
    };
  },
};
