import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, onTestFinished } from 'vitest';
import type { AgentAdapter } from '../agents/types';
import { unsandboxed } from '../checks/sandbox';
import { start } from '../commands';
import type { Office } from '../commands';
import type { RunEvent, WorkStep } from '../core/types';
import { fakeAgent } from '../sim/fakeAgent';
import { FakeHub } from '../sim/hub';
import { listRuns, places } from '../store/home';

export const TASK = 'T-100';
export const BRANCH = 'task/T-100';
export const CHECK = 'Unit tests';

/** A folder that is gone after the test. */
export function tempFolder(): string {
  const folder = mkdtempSync(join(tmpdir(), 'runner-test-'));
  onTestFinished(() => rmSync(folder, { recursive: true, force: true }));
  return folder;
}

export const plan = (text = 'Write the file.', revision = 'p1') =>
  `# ${TASK} plan, revision ${revision}\n\n${text}\n`;

export const board = (change: object = {}) =>
  `\`\`\`json\n${JSON.stringify({
    id: TASK, title: 'Test task', owner: 'builder', stage: 'building', planRevision: 'p1',
    branch: BRANCH, pr: null, doneWhen: 'It works.', blocker: null, ...change,
  })}\n\`\`\`\n`;

export const BLOCKER = { owner: 'yuvaraj', question: 'Which way?', since: '2027-01-01T00:00:00Z' };

export const verdict = (change: object = {}) => ({
  task: TASK, sequence: 1, kind: 'plan', verdict: 'PLAN_OK', planRevision: 'p1',
  reviewer: 'astra', publishedBy: 'yuvaraj', at: '2027-01-01T00:00:00Z', ...change,
});

export const verdictFile = (change: { sequence?: number } & object = {}) => ({
  [`reviews/astra/${TASK}/${change.sequence ?? 1}.json`]: JSON.stringify(verdict(change)),
});

// Counts its launches in a file that the tests can read
const COUNT = (file: string) => `
fs.appendFileSync(${JSON.stringify(file)}, 'x');
const launches = fs.readFileSync(${JSON.stringify(file)}, 'utf8').length;
`;
const BUILD = `
fs.mkdirSync('src', { recursive: true });
fs.writeFileSync('src/work.txt', input.includes('<finding>') ? 'fixed' : 'first try ' + launches);
answer({ summary: 'done', deletePaths: [] });
`;
const REVIEW = `
const { headSha } = JSON.parse(fs.readFileSync('context/task.json', 'utf8'));
const good = fs.readFileSync('candidate/src/work.txt', 'utf8') === 'fixed';
answer({ headSha, notes: '', verdict: good ? 'APPROVED' : 'CHANGES',
  findings: good ? [] : [{ file: 'src/work.txt', line: 1, problem: 'Say fixed.' }] });
`;

export interface Scene {
  hub: FakeHub;
  office: Office;
  runFile: string;
  folder: string;
  lines: string[];
  launches(role: AgentAdapter['role']): number;
  events(run?: string): readonly RunEvent[];
  steps(run?: string): string[];
  settings(change: object): void;
}

/** A made-up repository with an approved plan, and agents that need one fix. */
export function scene(
  options: { build?: string; review?: string; adapters?: AgentAdapter[]; settings?: object; copyOf?: Scene } = {},
): Scene {
  const folder = tempFolder();
  if (options.copyOf) cpSync(options.copyOf.folder, folder, { recursive: true });
  const hub = new FakeHub(folder);
  if (!options.copyOf) {
    hub.commit('main', { 'README.md': '# Test\n' });
    hub.commit('office/mailbox', { 'BOARD.md': board(), [`plans/${TASK}.md`]: plan() });
    hub.commit('office/mailbox', verdictFile());
  }
  const counter = (role: string) => join(folder, `${role}-launches`);
  const runFile = join(folder, 'run.json');
  const write = (change: object) =>
    writeFileSync(
      runFile,
      JSON.stringify({
        repo: hub.repo,
        task: TASK,
        builder: { id: 'builder', name: 'Claude', adapter: 'simulated-builder' },
        reviewer: { id: 'astra', name: 'Dot', adapter: 'simulated-reviewer' },
        allowedPaths: ['src/**'],
        checks: [{ name: CHECK, command: ['node', '-e', '0'] }],
        requiredChecks: [CHECK],
        ...options.settings,
        ...change,
      }),
    );
  write({});
  const lines: string[] = [];
  const home = join(folder, 'home');
  const firstRun = () => listRuns(home)[0]!.id;
  const events = (run = firstRun()) => listRuns(home).find(({ id }) => id === run)!.events!;
  return {
    hub, runFile, folder, lines, events,
    settings: write,
    office: {
      home,
      adapters: options.adapters ?? [
        fakeAgent('builder', COUNT(counter('builder')) + (options.build ?? BUILD)),
        fakeAgent('reviewer', COUNT(counter('reviewer')) + (options.review ?? REVIEW)),
      ],
      executor: unsandboxed,
      simulated: true,
      remote: () => hub.path,
      fetch: hub.fetch,
      obstacle: async () => null,
      confirm: async () => true,
      log: (line) => lines.push(line),
    },
    launches: (role) => {
      try {
        return readFileSync(counter(role), 'utf8').length;
      } catch {
        return 0;
      }
    },
    steps: (run) =>
      events(run).flatMap((event) => (event.type === 'step-started' ? [event.step.op] : [])),
  };
}

/** Cuts a run's log right after the nth event, like a crash at that moment. */
export function cutLog(scene: Scene, run: string, keep: number): RunEvent | undefined {
  const path = places(scene.office.home).journal(run);
  const lines = readFileSync(path, 'utf8').split('\n').slice(0, keep);
  writeFileSync(path, `${lines.join('\n')}\n`);
  return lines.length ? (JSON.parse(lines.at(-1)!) as RunEvent) : undefined;
}

export const isAgent = (step: WorkStep) => step.kind === 'build' || step.kind === 'review';

export const RUN = `${TASK}-run-1`;

/** What Yuvaraj does after a local review. */
export function publish({ hub, office }: Scene, op = 'build-2'): string {
  const sha = hub.publish(places(office.home).repository(hub.repo), `refs/runs/${RUN}/${op}`, BRANCH);
  hub.openPr(1, BRANCH);
  hub.checks.set(sha, { [CHECK]: 'success' });
  hub.commit('office/mailbox', { 'BOARD.md': board({ stage: 'review', pr: 1 }) });
  return sha;
}

export async function reviewed(options?: Parameters<typeof scene>[0]): Promise<Scene> {
  const s = scene(options);
  expect(await start(s.office, s.runFile)).toMatchObject({ status: 'reviewed-locally' });
  return s;
}
