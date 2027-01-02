import { writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { parseArgs } from 'node:util';
import { claudeCode } from './agents/claude';
import { codex } from './agents/codex';
import { bubblewrap, bubblewrapVersion, unsandboxed } from './checks/sandbox';
import { describeRun, RefusedError, resume, start, verify } from './commands';
import type { Office } from './commands';
import type { Outcome } from './core/types';
import { readOnlyGitHub } from './github/api';
import { summary, trace } from './report';
import { doctorObstacle, runDoctor } from './setup/doctor';
import { RunFileError } from './setup/runFile';
import { runDemo } from './sim/demo';
import { recordingOf } from './sim/record';
import { BusyError, defaultHome, listRuns, lockHome } from './store/home';
import { DamagedLogError } from './store/journal';
import { recordingDigest } from '../src/replay/recording';

const USAGE = `Agent Office runner

  demo                      Show one whole cycle with fake agents. Costs nothing.
  doctor                    Try every isolation boundary on this computer. Uses no account.
  start <run file>          Build and review one planned task with real agents.
  resume <run>              Continue a run that paused or was cut off.
  verify <run>              Compare a reviewed commit with GitHub now. Starts no agent.
  status [<run>]            Show the runs, or everything one run did.

  --record <file>           demo: also write the recording that the office replays
  --new-run                 start: allow another run for a task that already has one
  --review-first            start: check and review the branch as it is, before any build
  --repeat-step             resume: start the agent again that failed or was interrupted
  --trust-without-sandbox   Run the checks without isolation. Only for code you trust.

GitHub is only read. AGENT_OFFICE_GITHUB_TOKEN may hold a read-only token.
`;

/** Lines may quote an agent, so nothing in them may steer the terminal. */
const printable = (line: string) => line.replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, '');

const ADAPTERS = [claudeCode, codex];
const DONE: readonly Outcome['status'][] = ['reviewed-locally', 'ready', 'merged'];

async function main(): Promise<number> {
  const { values: flags, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      record: { type: 'string' },
      'new-run': { type: 'boolean', default: false },
      'review-first': { type: 'boolean', default: false },
      'repeat-step': { type: 'boolean', default: false },
      'trust-without-sandbox': { type: 'boolean', default: false },
      help: { type: 'boolean', default: false },
    },
  });
  const [command, subject, ...extra] = positionals;
  const log = (line: string) => console.log(printable(line));
  const home = defaultHome();
  const executor = flags['trust-without-sandbox'] ? unsandboxed : bubblewrap;
  if (flags.help || !command || extra.length > 0) {
    log(USAGE);
    return flags.help ? 0 : 1;
  }

  const stop = new AbortController();
  const office: Office = {
    home,
    adapters: ADAPTERS,
    executor,
    simulated: false,
    remote: (repo) => `https://github.com/${repo}.git`,
    fetch: readOnlyGitHub(process.env.AGENT_OFFICE_GITHUB_TOKEN),
    token: process.env.AGENT_OFFICE_GITHUB_TOKEN,
    obstacle: (adapters) => doctorObstacle(home, adapters, executor.isolated),
    confirm,
    log,
    signal: stop.signal,
  };
  const withStop = async (work: Promise<Outcome>) => {
    for (const signal of ['SIGINT', 'SIGTERM'] as const) {
      process.on(signal, () => {
        log('Stopping. The run can be continued later.');
        stop.abort();
      });
    }
    return DONE.includes((await work).status) ? 0 : 2;
  };
  const needs = (what: string): string => {
    if (!subject) throw new RefusedError(`"${command}" needs ${what}.`);
    return subject;
  };

  switch (command) {
    case 'demo': {
      if (executor.isolated && !bubblewrapVersion()) {
        throw new RefusedError('The demo needs bubblewrap (on Ubuntu: sudo apt install bubblewrap), or --trust-without-sandbox.');
      }
      if (flags.record && !executor.isolated) {
        throw new RefusedError('A recording needs the sandbox.');
      }
      let recording = '';
      const outcomes = await runDemo(executor, log, async (run) => {
        recording = await recordingOf(run);
      });
      if (flags.record) {
        writeFileSync(flags.record, recording);
        log(`Recorded in ${flags.record}. Its digest is ${recordingDigest(JSON.parse(recording))}`);
      }
      const seen = outcomes.map(({ status }) => status).join(', ');
      return seen === 'reviewed-locally, paused, ready, blocked' ? 0 : 2;
    }
    case 'doctor': {
      const unlock = await lockHome(home);
      try {
        const { parts } = await runDoctor(home, ADAPTERS, log);
        const ok = Object.values(parts).every(({ passed }) => passed);
        log(ok ? 'Every boundary held.' : 'Not ready for real runs. See the lines marked FAIL.');
        return ok ? 0 : 2;
      } finally {
        await unlock();
      }
    }
    case 'start':
      return withStop(
        start(office, needs('a run file'), {
          newRun: flags['new-run'],
          reviewFirst: flags['review-first'],
        }),
      );
    case 'resume':
      return withStop(resume(office, needs('a run'), { repeatStep: flags['repeat-step'] }));
    case 'verify':
      return withStop(verify(office, needs('a run')));
    case 'status': {
      if (subject) {
        const events = describeRun(home, subject);
        for (const line of [...trace(events), '', ...summary(events)]) log(line);
        return 0;
      }
      const runs = listRuns(home);
      if (runs.length === 0) log('There are no runs yet.');
      for (const { id, events } of runs) {
        log(`${id}: ${events ? summary(events)[0] : 'its log is damaged'}`);
      }
      return 0;
    }
    default:
      log(USAGE);
      return 1;
  }
}

/** Only a person at a terminal can confirm. There is no flag for it on purpose. */
async function confirm(lines: readonly string[]): Promise<boolean> {
  for (const line of lines) console.log(printable(line));
  if (!process.stdin.isTTY) {
    console.log('Nobody can confirm this here. Start it from a terminal.');
    return false;
  }
  const prompt = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return (await prompt.question('Type "yes" to start: ')).trim() === 'yes';
  } finally {
    prompt.close();
  }
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (error: unknown) => {
    const expected = [RefusedError, RunFileError, BusyError, DamagedLogError].some(
      (kind) => error instanceof kind,
    );
    console.error(expected ? (error as Error).message : error);
    process.exitCode = 1;
  },
);
