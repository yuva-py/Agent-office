import { createHash, randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { BUILD_SCHEMA, buildPrompt, formatFinding, REVIEW_SCHEMA, reviewPrompt } from './agents/prompts';
import type { Brief } from './agents/prompts';
import { AnswerError } from './agents/types';
import type { AgentAdapter, AgentAnswer } from './agents/types';
import { prepareDependencies, runChecks } from './checks/checks';
import type { Executor } from './checks/sandbox';
import type { Ports, Recovered } from './core/cycle';
import { isObject } from './core/read';
import type { Job, RunEvent, WorkStep } from './core/types';
import type { PrivateRepository } from './git/repository';
import type { createObserver } from './github/observer';
import { isStillRunning, ProcessError, runProcess, tail } from './process/run';
import type { AgentChoice, RunSettings } from './setup/runFile';
import { syncFolder, writeDurably } from './store/durable';
import { changesIn, collectChanges } from './workspace/folder';

type AgentStep = Extract<WorkStep, { kind: 'build' | 'review' }>;

export interface LiveContext {
  run: string;
  /** Everything about this run lies below this folder. */
  folder: string;
  dependencyCache: string;
  job: Job;
  brief: Brief;
  settings: RunSettings;
  git: PrivateRepository;
  observer: ReturnType<typeof createObserver>;
  builder: AgentAdapter;
  reviewer: AgentAdapter;
  executor: Executor;
  /** For the time of a step that is repeated. */
  events: () => readonly RunEvent[];
  signal?: AbortSignal;
}

const MINUTE = 60_000;
const CHECK_SUMMARY = 'checks.json';
// Made before a launch. Everything next to it is made at the launch or later
const INPUT = 'input';
const LAUNCH = 'launch.json';
// Written only after the program ended well with a readable answer
const COMPLETED = 'completed.json';
const OUTPUT = 'stdout.jsonl';
const PROCESS = 'process.json';

/** The real work behind each step. Fake agents use exactly the same path. */
export function createLivePorts(context: LiveContext): Ports {
  const { job, settings, git, brief, signal } = context;
  const rules = { allowed: settings.allowedPaths, allowedConfig: settings.allowedConfig };
  // What a session leaves behind, kept apart from everything the agent can reach
  const evidence = (op: string) => join(context.folder, 'evidence', op);
  const workFolder = (op: string) => join(context.folder, 'work', op);
  const candidateRef = (op: string) => `refs/runs/${context.run}/${op}`;

  /** A step starts only after the one before it was logged, so its folder can go. */
  async function tidy(op: string): Promise<void> {
    const work = join(context.folder, 'work');
    const old = existsSync(work) ? (await readdir(work)).filter((name) => name !== op) : [];
    await Promise.all(old.map((name) => rm(join(work, name), { recursive: true, force: true })));
  }

  async function observe({ op }: { op: string }) {
    await tidy(op);
    const look = await context.observer.look();
    if ('seen' in look) return look.seen;
    // Nothing is known, or something definite is wrong with the record itself
    return {
      repo: job.repo, pr: job.pr, planRevision: job.planRevision, planBlob: job.planBlob,
      baseSha: job.baseSha, headSha: null, open: false, merged: false, mergeable: null,
      checks: 'missing', simulated: job.simulated,
      ...('issue' in look
        ? { verified: true, issue: look.issue }
        : { verified: false, reason: look.reason }),
    };
  }

  /** Starts one session. Whatever happens, its output and prompt are kept. */
  async function launch(
    adapter: AgentAdapter,
    choice: AgentChoice,
    step: AgentStep,
    { prompt, schema, minutes }: { prompt: string; schema: object; minutes: number },
  ): Promise<AgentAnswer> {
    const { op } = step;
    const kept = evidence(op);
    const folder = workFolder(op);
    const sessionId = randomUUID();
    const command = await adapter.command({
      folder,
      scratch: join(kept, INPUT),
      sessionId,
      prompt,
      schema,
      model: choice.model,
      maxBudgetUsd: settings.maxBudgetUsd,
      allowApiKey: settings.allowApiKeys,
    });
    await writeFile(join(kept, INPUT, 'prompt.md'), prompt);
    writeDurably(
      join(kept, LAUNCH),
      JSON.stringify({ adapter: adapter.id, sessionId, command: command.command, args: command.args }, null, 2),
    );
    const { exitCode, stdout, stderr } = await runProcess({
      command: command.command,
      args: command.args,
      env: command.env,
      cwd: folder,
      input: prompt,
      timeoutMs: minutes * MINUTE,
      signal,
      stdoutFile: join(kept, OUTPUT),
      stderrFile: join(kept, 'stderr.txt'),
      processFile: join(kept, PROCESS),
    });
    if (exitCode !== 0) {
      let detail = tail(stderr, 300);
      try {
        adapter.read(stdout, sessionId);
      } catch (error) {
        // The agent's own account of the failure says more than its exit code
        if (error instanceof AnswerError && stdout.trim()) detail = error.message;
      }
      throw new ProcessError(
        `${adapter.label} ended with ${exitCode === null ? 'a signal' : `exit code ${exitCode}`}${detail ? `: ${detail}` : ''}`,
      );
    }
    const answer = adapter.read(stdout, sessionId);
    writeDurably(join(kept, COMPLETED), completion(step, sessionId, stdout));
    return answer;
  }

  /** What proves that this very step succeeded, with this very output. */
  function completion(step: AgentStep, sessionId: string, stdout: string): string {
    const output = createHash('sha256').update(stdout).digest('hex');
    return JSON.stringify({ run: context.run, step, sessionId, exitCode: 0, output }, null, 2);
  }

  /** The answer of a session that is proven to have succeeded, or null. */
  function provenAnswer(adapter: AgentAdapter, step: AgentStep): AgentAnswer | null {
    const read = (name: string) => readFileSync(join(evidence(step.op), name), 'utf8');
    try {
      const { sessionId } = JSON.parse(read(LAUNCH)) as { sessionId: string };
      const stdout = read(OUTPUT);
      if (read(COMPLETED) !== completion(step, sessionId, stdout)) return null;
      return adapter.read(stdout, sessionId);
    } catch {
      return null;
    }
  }

  /**
   * Whether a step surely never began. Nothing may speak against it, so a file that
   * went missing can never cost a second session.
   */
  async function neverLaunched({ op }: AgentStep): Promise<boolean> {
    const kept = evidence(op);
    const leftovers = existsSync(kept)
      ? (await readdir(kept)).some((name) => name !== INPUT)
      : // The evidence folder is made before the workspace
        existsSync(workFolder(op));
    return !leftovers && !(await git.has(candidateRef(op)));
  }

  /** The program of a step, if it is known to be at work right now. */
  function runningProcess(op: string): number | null {
    const file = join(evidence(op), PROCESS);
    try {
      if (!isStillRunning(file)) return null;
      return (JSON.parse(readFileSync(file, 'utf8')) as { pid: number }).pid;
    } catch {
      return null;
    }
  }

  /** Folders for a step. Every attempt has its own operation ID, so they are new. */
  async function prepare(op: string): Promise<{ kept: string; folder: string }> {
    const kept = evidence(op);
    const folder = workFolder(op);
    if (existsSync(kept) || existsSync(folder)) {
      throw new ProcessError('files of an earlier attempt are already there, so nothing was started');
    }
    await tidy(op);
    await mkdir(join(kept, INPUT), { recursive: true, mode: 0o700 });
    await mkdir(folder, { recursive: true, mode: 0o700 });
    syncFolder(join(context.folder, 'evidence'));
    syncFolder(context.folder);
    return { kept, folder };
  }

  /** Turns a finished session's folder into a candidate. Safe to repeat. */
  async function commitBuild(step: Extract<WorkStep, { kind: 'build' }>, session: AgentAnswer) {
    const { answer, sessionId, usage } = session;
    const asked = isObject(answer) ? answer.deletePaths : undefined;
    const deletePaths = Array.isArray(asked) ? asked.filter((path) => typeof path === 'string') : [];
    const original = await git.list(step.parentSha);
    const changes = await collectChanges(workFolder(step.op), original, rules, deletePaths);
    const about = {
      sessionId,
      adapter: context.builder.id,
      usage,
      summary: isObject(answer) ? answer.summary : undefined,
      changed: changes.map(({ path }) => path),
    };
    let headSha = step.parentSha;
    if (changes.length > 0) {
      const started = context
        .events()
        .find((event) => event.type === 'step-started' && event.step.op === step.op);
      headSha = await git.commit(
        step.parentSha,
        changes,
        `${job.task}: ${brief.title} (round ${step.round})\n\nBuilt by ${settings.builder.name}, committed by the Agent Office runner.\nRun: ${context.run}\n`,
        new Date(started?.at ?? 0),
        join(evidence(step.op), 'index'),
      );
      await git.keep(candidateRef(step.op), headSha);
    }
    return { status: 'completed', candidate: { headSha, baseSha: job.baseSha }, ...about };
  }

  /** The runner states what was reviewed. Only the judgement is the agent's. */
  async function readVerdict(step: Extract<WorkStep, { kind: 'review' }>, session: AgentAnswer) {
    const { answer, sessionId, usage } = session;
    const folder = workFolder(step.op);
    const tampered = await changesIn(
      join(folder, 'candidate'),
      await git.list(step.binding.headSha),
    );
    if (tampered.length > 0) {
      throw new ProcessError('the reviewed copy was changed during the review');
    }
    const about = { sessionId, adapter: context.reviewer.id, usage };
    if (!isObject(answer)) return { ...about, answer };
    return {
      ...about,
      ...step.binding,
      // Proves nothing by itself, but catches an answer about another commit
      headSha: answer.headSha,
      verdict: answer.verdict,
      findings: Array.isArray(answer.findings) ? answer.findings.map(formatFinding) : null,
      notes: answer.notes,
    };
  }

  return {
    observe,

    async build(step) {
      const { folder } = await prepare(step.op);
      const original = await git.export(step.parentSha, folder);
      if ((await changesIn(folder, original)).length > 0) {
        throw new ProcessError('the builder’s copy does not match its commit');
      }
      const session = await launch(context.builder, settings.builder, step, {
        prompt: buildPrompt(brief, rules, settings.checks, step.feedback),
        schema: BUILD_SCHEMA,
        minutes: settings.minutes.build,
      });
      return commitBuild(step, session);
    },

    async check(step) {
      await tidy(step.op);
      const limits = { repo: git, signal, timeoutMs: settings.minutes.check * MINUTE };
      const dependencies = await prepareDependencies(
        job.baseSha,
        settings.dependencies,
        // Unsandboxed checks could alter what they share
        join(context.dependencyCache, context.executor.isolated ? 'isolated' : 'trusted'),
        limits,
      );
      const folder = workFolder(step.op);
      const result = await runChecks(step.headSha, settings.checks, dependencies, folder, {
        ...limits,
        executor: context.executor,
      });
      await mkdir(evidence(step.op), { recursive: true });
      await writeFile(
        join(evidence(step.op), CHECK_SUMMARY),
        JSON.stringify({ isolated: context.executor.isolated, ...result }, null, 2),
      );
      return { ...result, isolated: context.executor.isolated };
    },

    async review(step) {
      const { folder } = await prepare(step.op);
      const { binding } = step;
      await mkdir(join(folder, 'candidate'));
      await mkdir(join(folder, 'context'));
      await git.export(binding.headSha, join(folder, 'candidate'));
      const put = (name: string, text: string) => writeFile(join(folder, 'context', name), text);
      await put('change.diff', await git.diff(binding.baseSha, binding.headSha));
      await put('plan.md', brief.plan);
      await put(
        'task.json',
        JSON.stringify(
          { task: brief.task, ...binding, checks: settings.checks.map(({ name }) => ({ name, result: 'pass' })) },
          null,
          2,
        ),
      );
      const session = await launch(context.reviewer, settings.reviewer, step, {
        prompt: reviewPrompt(brief, step.earlierFindings),
        schema: REVIEW_SCHEMA,
        minutes: settings.minutes.review,
      });
      return readVerdict(step, session);
    },

    async recover(step): Promise<Recovered> {
      if (await neverLaunched(step)) return { kind: 'not-started' };
      const adapter = step.kind === 'build' ? context.builder : context.reviewer;
      const pid = runningProcess(step.op);
      if (pid !== null) {
        return {
          kind: 'running',
          reason: `${adapter.label} is still running as process ${pid}. Wait for it, or end it, then continue the run`,
        };
      }
      // An answer alone proves nothing: the program may have failed after giving it
      const session = provenAnswer(adapter, step);
      if (!session) {
        return {
          kind: 'unknown',
          reason: existsSync(join(evidence(step.op), PROCESS))
            ? `there is no proof that ${adapter.label} succeeded`
            : `${adapter.label} may have been started, and may even still run. Check that before you repeat the step`,
        };
      }
      return { kind: 'result', result: await finishFrom(step, session) };
    },
  };

  async function finishFrom(step: AgentStep, session: AgentAnswer): Promise<unknown> {
    const folder = workFolder(step.op);
    if (!existsSync(folder) || (await readdir(folder)).length === 0) {
      throw new ProcessError('its folder is gone, so the result cannot be confirmed');
    }
    return step.kind === 'build' ? commitBuild(step, session) : readVerdict(step, session);
  }
}
