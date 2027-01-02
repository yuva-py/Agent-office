import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import type { AgentAdapter } from './agents/types';
import type { Executor } from './checks/sandbox';
import { advance } from './core/cycle';
import type { Journal } from './core/cycle';
import { approvedCandidate, decide, isAgentStep, replay } from './core/decide';
import { isObject } from './core/read';
import type { Job, Outcome, RunEvent } from './core/types';
import { PrivateRepository } from './git/repository';
import { createObserver } from './github/observer';
import { createLivePorts } from './live';
import { publishSteps, summary } from './report';
import { readRunFile, settingsDigest } from './setup/runFile';
import type { RunSettings } from './setup/runFile';
import { createRunFolder, listRuns, lockHome, places } from './store/home';
import { openJournal } from './store/journal';

/** Everything a command needs from the outside. Tests and the demo bring their own. */
export interface Office {
  home: string;
  adapters: readonly AgentAdapter[];
  executor: Executor;
  /** Fake agents and a made-up repository. */
  simulated: boolean;
  remote: (repo: string) => string;
  fetch: typeof fetch;
  token?: string;
  /** Why real agents may not be started on this computer, or null. */
  obstacle: (adapters: readonly AgentAdapter[]) => Promise<string | null>;
  /** Shows what will happen and asks Yuvaraj. Only a clear yes counts. */
  confirm: (lines: readonly string[]) => Promise<boolean>;
  log: (line: string) => void;
  signal?: AbortSignal;
  now?: () => Date;
}

/** Nothing was started, and this is why. */
export class RefusedError extends Error {}

interface Details {
  settings: RunSettings;
  settingsDigest: string;
  settingsFile: string;
  title: string;
  doneWhen: string;
  branch: string;
  mailboxSha: string;
  isolated: boolean;
  builder: { name: string; agent: string };
  reviewer: { name: string; agent: string };
}

// A task in any other stage is not planned, already finished, or waiting for a decision
const STAGES = ['plan', 'building', 'changes', 'review'];

export async function start(
  office: Office,
  runFile: string,
  options: { newRun?: boolean; reviewFirst?: boolean } = {},
): Promise<Outcome> {
  if (!existsSync(runFile)) throw new RefusedError(`There is no run file ${runFile}.`);
  const settings = readRunFile(readFileSync(runFile, 'utf8'));
  const agents = pickAgents(office, settings);
  const unlock = await lockHome(office.home);
  try {
    refuseDuplicate(office, settings, options.newRun === true);
    const { git, observer } = await connect(office, settings);
    const look = await observer.look();
    if ('reason' in look) throw new RefusedError(`GitHub could not be verified: ${look.reason}.`);
    if ('issue' in look) throw new RefusedError(`${look.issue}.`);
    const { seen } = look;
    if (seen.merged || seen.cancelled) {
      const status = seen.merged ? 'merged' : 'cancelled';
      office.log(`${settings.task} is already ${status}. Nothing was started.`);
      return { status, reason: 'Nothing was started' };
    }
    if (seen.issue || !seen.planBlob) throw new RefusedError(`${seen.issue ?? 'The plan is missing'}.`);
    if (!STAGES.includes(seen.stage)) {
      throw new RefusedError(`${settings.task} is in the stage "${seen.stage}" on the board.`);
    }
    if (seen.owner !== settings.builder.id) {
      throw new RefusedError(`The board gives ${settings.task} to "${seen.owner}", not "${settings.builder.id}".`);
    }
    const startSha = seen.headSha ?? seen.baseSha;
    if (!(await git.contains(startSha, seen.baseSha))) {
      throw new RefusedError(
        `${seen.branch} does not contain the newest ${settings.baseBranch} (${seen.baseSha}). Merge it into the branch first.`,
      );
    }
    if (options.reviewFirst && startSha === seen.baseSha) {
      throw new RefusedError('There is no work on the branch to review yet.');
    }

    const job: Job = {
      task: settings.task,
      repo: settings.repo,
      pr: seen.pr,
      planRevision: seen.planRevision,
      planBlob: seen.planBlob,
      baseSha: seen.baseSha,
      startSha,
      builder: settings.builder.id,
      reviewer: settings.reviewer.id,
      maxFixes: settings.maxFixes,
      ...(options.reviewFirst && { reviewFirst: true }),
      ...(office.simulated && { simulated: true }),
    };
    const builds = settings.maxFixes + (options.reviewFirst ? 0 : 1);
    await askFirst(office, settings, agents, `Start ${job.task}, plan ${job.planRevision}, from ${startSha}`, builds, settings.maxFixes + 1);

    const run = createRunFolder(office.home, settings.task);
    const details: Details = {
      settings,
      settingsDigest: settingsDigest(settings),
      settingsFile: realpathSync(runFile),
      title: seen.title,
      doneWhen: seen.doneWhen,
      branch: seen.branch,
      mailboxSha: seen.mailboxSha,
      isolated: office.executor.isolated,
      builder: { name: settings.builder.name, agent: agents.builder.label },
      reviewer: { name: settings.reviewer.name, agent: agents.reviewer.label },
    };
    const journal = openJournal(places(office.home).journal(run), office.now);
    try {
      journal.append({ type: 'run-started', run, job, details });
      office.log(`Run ${run} has started.`);
      return await drive(office, journal, details, agents, { git, observer }, true);
    } finally {
      journal.close();
    }
  } finally {
    await unlock();
  }
}

/** Continues a run that paused or was cut off. */
export function resume(
  office: Office,
  run: string,
  options: { repeatStep?: boolean } = {},
): Promise<Outcome> {
  return pickUp(office, run, async (journal, details, agents) => {
    const state = replay(journal.events);
    if (approvedCandidate(state)) {
      throw new RefusedError(`${run} has its review. Use "verify ${run}".`);
    }
    const failed = state.failed && isAgentStep(state.failed.step) ? state.failed.step : null;
    if (options.repeatStep && !failed) {
      throw new RefusedError('No agent step failed or was interrupted, so there is none to repeat.');
    }
    if (failed && !options.repeatStep) {
      throw new RefusedError(
        `${failed.op} ended without a result (${state.failed!.reason}). To start that agent again, which costs another session: resume ${run} --repeat-step`,
      );
    }
    // Looking at GitHub again may help a run. Nothing else changes by waiting
    const next = decide({ ...state, observation: null });
    if (next.kind === 'stop' && !failed && next.outcome.status === 'blocked') {
      throw new RefusedError(`${run} has ended. ${next.outcome.reason}.`);
    }
    const { job } = state;
    await askFirst(
      office,
      details.settings,
      agents,
      failed && options.repeatStep ? `Start ${failed.op} again` : `Continue ${run}`,
      Math.max(0, job.maxFixes + 1 - state.rounds.length),
      Math.max(0, job.maxFixes + 1 - state.rounds.filter(({ review }) => review).length),
    );
    if (options.repeatStep && failed) journal.append({ type: 'step-abandoned', op: failed.op });
    journal.append({ type: 'resumed', command: options.repeatStep ? 'resume --repeat-step' : 'resume' });
    return true;
  });
}

/** Compares a reviewed commit with GitHub as it is now. Never starts an agent. */
export function verify(office: Office, run: string): Promise<Outcome> {
  return pickUp(office, run, async (journal) => {
    if (!approvedCandidate(replay(journal.events))) {
      throw new RefusedError(`${run} has no approved commit to verify.`);
    }
    journal.append({ type: 'resumed', command: 'verify' });
    return false;
  });
}

async function pickUp(
  office: Office,
  run: string,
  prepare: (
    journal: Journal,
    details: Details,
    agents: Agents,
  ) => Promise<boolean>,
): Promise<Outcome> {
  const path = places(office.home).journal(run);
  if (!/^[\w-]+$/.test(run) || !existsSync(path)) throw new RefusedError(`There is no run ${run}.`);
  const unlock = await lockHome(office.home);
  try {
    const journal = openJournal(path, office.now);
    try {
      const details = readDetails(journal.events, run);
      refuseChangedSettings(details);
      const { job } = replay(journal.events);
      if (Boolean(job.simulated) !== office.simulated) {
        throw new RefusedError('Simulated and real runs cannot be mixed.');
      }
      if (details.isolated && !office.executor.isolated) {
        throw new RefusedError(`${run} was started with sandboxed checks and keeps them.`);
      }
      const agents = pickAgents(office, details.settings);
      const allowAgents = await prepare(journal, details, agents);
      const connection = await connect(office, details.settings);
      return await drive(office, journal, details, agents, connection, allowAgents);
    } finally {
      journal.close();
    }
  } finally {
    await unlock();
  }
}

type Agents = { builder: AgentAdapter; reviewer: AgentAdapter };

/** Runs until the decisions say stop, then tells the result. */
async function drive(
  office: Office,
  journal: Journal,
  details: Details,
  agents: Agents,
  { git, observer }: Awaited<ReturnType<typeof connect>>,
  allowAgents: boolean,
): Promise<Outcome> {
  const { job } = replay(journal.events);
  const { run } = journal.events[0] as Extract<RunEvent, { type: 'run-started' }>;
  const ports = createLivePorts({
    run,
    folder: places(office.home).run(run),
    dependencyCache: places(office.home).dependencies,
    job,
    brief: {
      task: job.task,
      title: details.title,
      doneWhen: details.doneWhen,
      plan: await git.readBlob(job.planBlob!),
    },
    settings: details.settings,
    git,
    observer,
    ...agents,
    executor: office.executor,
    events: () => journal.events,
    signal: office.signal,
  });
  const outcome = await advance(journal, ports, { agents: allowAgents, signal: office.signal });
  const lines = [
    ...summary(journal.events),
    ...publishSteps(git.path, journal.events, details.branch),
  ];
  for (const line of lines) office.log(line);
  return outcome;
}

async function connect(office: Office, settings: RunSettings) {
  const { repo, task, baseBranch, mailboxBranch, team, requiredChecks } = settings;
  const git = await PrivateRepository.open(
    places(office.home).repository(repo),
    office.remote(repo),
    office.token,
  );
  const observer = createObserver({
    repo, task, baseBranch, mailboxBranch, team, requiredChecks, git,
    fetch: office.fetch,
    simulated: office.simulated,
  });
  return { git, observer };
}

function pickAgents(office: Office, { builder, reviewer }: RunSettings): Agents {
  const find = (id: string, role: AgentAdapter['role']) => {
    const adapter = office.adapters.find((known) => known.id === id && known.role === role);
    if (!adapter) throw new RefusedError(`"${id}" cannot work as the ${role} here.`);
    return adapter;
  };
  const agents = { builder: find(builder.adapter, 'builder'), reviewer: find(reviewer.adapter, 'reviewer') };
  if (agents.builder.provider === agents.reviewer.provider) {
    throw new RefusedError('The builder and the reviewer must come from different providers.');
  }
  if ([agents.builder, agents.reviewer].some(({ simulated }) => simulated !== office.simulated)) {
    throw new RefusedError('Simulated agents cannot work on a real repository.');
  }
  return agents;
}

function refuseDuplicate(office: Office, { repo, task }: RunSettings, newRun: boolean): void {
  if (newRun) return;
  const same = listRuns(office.home).filter(({ id, events }) => {
    const first = events?.[0];
    return first?.type === 'run-started'
      ? first.job.repo === repo && first.job.task === task
      : id.startsWith(`${task}-run-`);
  });
  const last = same.at(-1);
  if (last) {
    throw new RefusedError(
      `${task} already has the run ${last.id}. Use "status ${last.id}", or add --new-run to start another one on purpose.`,
    );
  }
}

function readDetails(events: readonly RunEvent[], run: string): Details {
  const first = events[0];
  if (first?.type !== 'run-started' || !isObject(first.details)) {
    throw new RefusedError(`${run} never got started. Start the task again with --new-run.`);
  }
  return first.details as unknown as Details;
}

function refuseChangedSettings({ settings, settingsDigest: digest, settingsFile }: Details): void {
  const refuse = () => {
    throw new RefusedError(
      `${settingsFile} has changed since the run started. Undo that, or start a new run to use it.`,
    );
  };
  // The log's own copy counts, so a file that is gone changes nothing
  if (!existsSync(settingsFile)) return;
  let current: RunSettings;
  try {
    current = readRunFile(readFileSync(settingsFile, 'utf8'));
  } catch {
    return refuse();
  }
  if (settingsDigest(settings) !== digest || settingsDigest(current) !== digest) refuse();
}

/** No agent starts before Yuvaraj saw what it is and what it may cost. */
async function askFirst(
  office: Office,
  settings: RunSettings,
  agents: Agents,
  what: string,
  builds: number,
  reviews: number,
): Promise<void> {
  const used = [agents.builder, agents.reviewer];
  const obstacle = await office.obstacle(used);
  if (obstacle) throw new RefusedError(obstacle);
  const lines = [what];
  for (const adapter of used) {
    const status = await adapter.inspect();
    if (!status.ok) throw new RefusedError(`${status.problem}.`);
    const usesKey = settings.allowApiKeys && status.apiKeyPresent;
    if (!status.signedIn && !usesKey) throw new RefusedError(`${adapter.label} is not signed in.`);
    const billing = usesKey
      ? 'uses your API key, which costs money'
      : `uses your sign-in (${status.signIn})${status.apiKeyPresent ? '; your API key is hidden from it' : ''}`;
    lines.push(`${adapter.role}: ${adapter.label} ${status.version}, ${billing}`);
  }
  lines.push(
    `At most ${builds} build and ${reviews} review sessions, up to ${settings.minutes.build} and ${settings.minutes.review} minutes each`,
    settings.maxBudgetUsd
      ? `Spending cap per session: $${settings.maxBudgetUsd}, only for agents that support one`
      : 'No spending cap is set',
    office.executor.isolated
      ? 'Checks run in a sandbox'
      : 'CHECKS RUN WITHOUT A SANDBOX, with everything your user can reach',
  );
  if (!(await office.confirm(lines))) throw new RefusedError('You did not confirm. Nothing was started.');
}

/** For `status`, which reads only. */
export function describeRun(home: string, run: string): readonly RunEvent[] {
  const found = listRuns(home).find(({ id }) => id === run);
  if (!found) throw new RefusedError(`There is no run ${run}.`);
  if (!found.events) throw new RefusedError(`The log of ${run} is damaged: ${join(places(home).run(run), 'journal.jsonl')}`);
  return found.events;
}
