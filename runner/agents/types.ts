/** One session with one agent. The runner prepares everything it can see. */
export interface Launch {
  /** The agent's working folder, and the only one it may use. */
  folder: string;
  /** For files the command line needs. The agent cannot see them. */
  scratch: string;
  sessionId: string;
  prompt: string;
  /** Shape of the final answer. */
  schema: object;
  model?: string;
  maxBudgetUsd?: number;
  /** Lets the agent's own API key through, which costs money. */
  allowApiKey: boolean;
  /** Points the agent at a scripted stand-in. Used by `doctor` only. */
  standIn?: { url: string; home: string };
}

export interface AgentCommand {
  command: string;
  args: string[];
  env: Record<string, string>;
}

export interface AgentAnswer {
  sessionId: string;
  answer: unknown;
  /** As reported by the agent. An estimate, not a bill. */
  usage?: unknown;
}

/** Everything the runner has to know about one provider. */
export interface AgentAdapter {
  id: string;
  label: string;
  provider: string;
  role: 'builder' | 'reviewer';
  simulated: boolean;
  command(launch: Launch): Promise<AgentCommand>;
  /** Reads finished output. Throws on anything that is not a complete answer. */
  read(stdout: string, sessionId: string): AgentAnswer;
  /** Version, program and sign-in, or why it cannot be used. */
  inspect(): Promise<AgentStatus>;
}

export type AgentStatus =
  | {
      ok: true;
      version: string;
      program: string;
      signIn: string;
      signedIn: boolean;
      /** An API key is present, which would be billed separately. */
      apiKeyPresent: boolean;
    }
  | { ok: false; problem: string };

/** The output does not hold one complete answer. */
export class AnswerError extends Error {}

/** Every line of a JSONL output. A cut-off or foreign line is an error. */
export function readLines(stdout: string): Record<string, unknown>[] {
  return stdout
    .split('\n')
    .filter((line) => line.trim())
    .map((line) => {
      try {
        const value: unknown = JSON.parse(line);
        if (typeof value === 'object' && value !== null) {
          return value as Record<string, unknown>;
        }
      } catch {
        // falls through to the same answer
      }
      throw new AnswerError('its output is not readable JSON');
    });
}
