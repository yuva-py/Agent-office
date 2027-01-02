import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Executor } from '../checks/sandbox';
import { start, verify } from '../commands';
import type { Office } from '../commands';
import type { Outcome } from '../core/types';
import { trace } from '../report';
import { listRuns, places } from '../store/home';
import { fakeAgent } from './fakeAgent';
import { FakeHub } from './hub';

const TASK = 'DEMO-1';
const BRANCH = 'task/DEMO-1-outdated-review';
const PLAN = `# ${TASK} plan, revision p1

1. Add isOutdated(reviewed, head) to src/outdated.js. It is true when the code changed after the review.
`;
const BOARD = {
  id: TASK, title: 'Warn about an outdated review', owner: 'builder', stage: 'building',
  planRevision: 'p1', branch: BRANCH, pr: null as number | null,
  doneWhen: 'A new commit after a review shows a warning.', blocker: null,
};
const board = (record: object) => `# Board\n\n\`\`\`json\n${JSON.stringify(record, null, 2)}\n\`\`\`\n`;

// The first version only compares short SHAs, a mistake this project cares about
const BUILDER = `
const fixing = input.includes('<finding>');
fs.mkdirSync('src', { recursive: true });
fs.mkdirSync('test', { recursive: true });
fs.writeFileSync('src/outdated.js', fixing
  ? 'export const isOutdated = (reviewed, head) => reviewed !== head;\\n'
  : 'export const isOutdated = (reviewed, head) =>\\n  reviewed.slice(0, 7) !== head.slice(0, 7);\\n');
fs.writeFileSync('test/outdated.test.js', [
  "import assert from 'node:assert/strict';",
  "import test from 'node:test';",
  "import { isOutdated } from '../src/outdated.js';",
  "test('a new commit makes a review outdated', () => assert.ok(isOutdated('a'.repeat(40), 'b'.repeat(40))));",
  "test('the same commit does not', () => assert.ok(!isOutdated('a'.repeat(40), 'a'.repeat(40))));",
  ...(fixing ? ["test('a shared prefix is not the same commit', () => assert.ok(isOutdated('1234567' + 'a'.repeat(33), '1234567' + 'b'.repeat(33))));"] : []),
  '',
].join('\\n'));
answer({ summary: fixing ? 'Compares full SHAs now.' : 'Added isOutdated.', deletePaths: [] });
`;

// It looks at the code it was given and knows nothing about the builder
const REVIEWER = `
const { headSha } = JSON.parse(fs.readFileSync('context/task.json', 'utf8'));
const code = fs.readFileSync('candidate/src/outdated.js', 'utf8');
const line = code.split('\\n').findIndex((text) => text.includes('slice(0, 7)')) + 1;
answer(line > 0
  ? { headSha, verdict: 'CHANGES', notes: '', findings: [{ file: 'src/outdated.js', line, problem: 'Two different commits can share their first seven characters. Compare the full SHAs, and test that case.' }] }
  : { headSha, verdict: 'APPROVED', notes: 'Full SHAs are compared and tested.', findings: [] });
`;

/** One whole review cycle with fake agents, on a made-up repository. */
export async function runDemo(
  executor: Executor,
  log: (line: string) => void,
): Promise<Outcome[]> {
  const folder = await mkdtemp(join(tmpdir(), 'agent-office-demo-'));
  const say = (line: string) => log(line.startsWith('SIMULATED') ? line : `SIMULATED  ${line}`);
  try {
    const hub = new FakeHub(folder);
    hub.commit('main', {
      'package.json': '{ "name": "demo", "type": "module" }\n',
      'README.md': '# Demo\n',
    });
    hub.commit('office/mailbox', { 'BOARD.md': board(BOARD), [`plans/${TASK}.md`]: PLAN });
    hub.commit('office/mailbox', {
      [`reviews/astra/${TASK}/1.json`]: JSON.stringify({
        task: TASK, sequence: 1, kind: 'plan', verdict: 'PLAN_OK', planRevision: 'p1',
        reviewer: 'astra', publishedBy: 'yuvaraj', at: '2027-01-02T00:00:00Z',
      }),
    });

    const runFile = join(folder, 'run.json');
    await writeFile(
      runFile,
      JSON.stringify({
        repo: hub.repo,
        task: TASK,
        builder: { id: 'builder', name: 'Builder', adapter: 'simulated-builder' },
        reviewer: { id: 'astra', name: 'Reviewer', adapter: 'simulated-reviewer' },
        allowedPaths: ['src/**', 'test/**'],
        checks: [{ name: 'Unit tests', command: ['node', '--test'] }],
        requiredChecks: ['Unit tests'],
      }),
    );
    const office: Office = {
      home: join(folder, 'home'),
      adapters: [fakeAgent('builder', BUILDER), fakeAgent('reviewer', REVIEWER)],
      executor,
      simulated: true,
      remote: () => hub.path,
      fetch: hub.fetch,
      obstacle: async () => null,
      confirm: async () => true,
      log: say,
    };
    const outcomes: Outcome[] = [];
    const step = async (title: string, work: () => Promise<Outcome>) => {
      say('');
      say(`--- ${title}`);
      const outcome = await work();
      outcomes.push(outcome);
      return outcome;
    };

    const local = await step('Build, review, fix and review again', () => start(office, runFile));
    const run = listRuns(office.home)[0]!.id;
    if (local.reviewedSha) {
      const ref = `refs/runs/${run}/build-2`;
      const sha = hub.publish(places(office.home).repository(hub.repo), ref, BRANCH);
      say('');
      say(`You publish ${sha} and open PR #1. Its check has not finished.`);
      hub.openPr(1, BRANCH);
      hub.checks.set(sha, { 'Unit tests': null });
      hub.commit('office/mailbox', { 'BOARD.md': board({ ...BOARD, stage: 'review', pr: 1 }) });
      await step('Verify while the check runs', () => verify(office, run));
      hub.checks.set(sha, { 'Unit tests': 'success' });
      await step('Verify after the check passed', () => verify(office, run));
      hub.commit('main', { 'README.md': '# Demo\n\nSomeone else merged this.\n' });
      await step('Verify after main has moved', () => verify(office, run));
    }

    say('');
    say('--- The whole run, from its log');
    const { journal } = places(office.home);
    const events = (await readFile(journal(run), 'utf8')).trim().split('\n').map((line) => JSON.parse(line));
    for (const line of trace(events)) say(line);
    return outcomes;
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}
