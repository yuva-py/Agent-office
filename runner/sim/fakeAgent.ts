import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isObject } from '../core/read';
import { pickEnv } from '../process/run';
import { AnswerError, readLines } from '../agents/types';
import type { AgentAdapter } from '../agents/types';

/**
 * An agent without a model: a small Node program that plays one role. It is a real
 * process with a real folder, prompt and output, started like the others.
 * It gets the prompt as `input` and answers by calling `answer(...)`.
 */
export function fakeAgent(role: AgentAdapter['role'], script: string): AgentAdapter {
  return {
    id: `simulated-${role}`,
    label: `Simulated ${role}`,
    provider: `simulated-${role}`,
    role,
    simulated: true,
    async command({ scratch, sessionId }) {
      const file = join(scratch, 'agent', 'agent.cjs');
      await mkdir(join(scratch, 'agent'), { recursive: true });
      await writeFile(file, `${PRELUDE}\n(async () => {\n${script}\n})();\n`);
      return { command: process.execPath, args: [file, sessionId], env: pickEnv(['PATH']) };
    },
    read(stdout, sessionId) {
      const last = readLines(stdout).at(-1);
      if (last?.session !== sessionId || !isObject(last)) {
        throw new AnswerError('it ended without a result');
      }
      return { sessionId, answer: last.answer };
    },
    async inspect() {
      return {
        ok: true, version: '(no model)', program: process.execPath,
        signIn: 'none needed', signedIn: true, apiKeyPresent: false,
      };
    },
  };
}

const PRELUDE = `
const fs = require('node:fs');
const input = fs.readFileSync(0, 'utf8');
const answer = (value) => console.log(JSON.stringify({ session: process.argv[2], answer: value }));
`;
