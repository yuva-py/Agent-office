import { replay } from '../../runner/core/decide';
import type { RunState } from '../../runner/core/decide';
import type { Outcome, RunEvent } from '../../runner/core/types';
import { desksFor } from '../state/team';
import type { MemberRole, TeamMember } from '../state/types';
import { deriveOfficeView, shortSha } from '../state/view';
import type { DeskView, Handoff, OfficeView, QueueItem } from '../state/view';
import type { Recording } from './recording';

export const STEP_IDS = [
  'task', 'built', 'review', 'rejected', 'fixed', 'approved', 'published', 'was-ready', 'outdated',
] as const;
export type StepId = (typeof STEP_IDS)[number];

export interface Fact {
  label: string;
  value: string;
  /** Not in the recording. This page worked it out. */
  inferred?: true;
}

export interface CodeLine {
  number: number | null;
  text: string;
  kind: 'same' | 'added' | 'removed' | 'marked';
}

export interface CodeFile {
  path: string;
  lines: CodeLine[];
}

/** One thing that must hold before a merge. */
export interface Condition {
  state: 'yes' | 'waiting' | 'no' | 'old';
  text: string;
  detail: string;
}

/** What the step is about, shown beside the room. */
export type Exhibit =
  | { kind: 'goal'; task: string; goal: string }
  | {
      kind: 'code';
      files: CodeFile[];
      checks: string;
      /** The reviewer's words on the marked line. */
      finding?: { where: string; text: string };
      /** Shown on request: the tests that did not catch it. */
      tests?: CodeFile;
    }
  | { kind: 'conditions'; conditions: Condition[] };

export interface StoryStep {
  id: StepId;
  label: string;
  title: string;
  text: string;
  status: Outcome['status'] | 'building' | 'checked' | 'in-review' | 'changes';
  nextActor: MemberRole | null;
  /** In plain English, for somebody who has never seen the office. */
  nextAction: string;
  headSha: string | null;
  baseSha: string;
  /** The part of the log that this step tells. Every event belongs to one step. */
  events: RunEvent[];
  facts: Fact[];
  exhibit: Exhibit;
  /** What the room and the text beside it both draw. */
  view: OfficeView;
}

const TEAM: readonly TeamMember[] = [
  { id: 'builder', name: 'Builder', role: 'builder' },
  { id: 'astra', name: 'Reviewer', role: 'reviewer' },
  { id: 'you', name: 'You', role: 'boss' },
];
export const NAMES: Record<MemberRole, string> = { builder: 'Builder', reviewer: 'Reviewer', boss: 'You' };

/** Where each of them sits. */
export const DESK_OF: Record<MemberRole, string> = {
  builder: 'builder', reviewer: 'astra', boss: 'boss-office',
};

/** The last event of each step. The log is known, so each of these exists. */
function stepEnds(events: readonly RunEvent[]): number[] {
  const after = (found: (event: RunEvent) => boolean) => {
    const index = events.findIndex(found);
    if (index < 0) throw new Error('The recording does not hold the whole story.');
    return index + 1;
  };
  const started = (op: string) =>
    after((event) => event.type === 'step-started' && event.step.op === op);
  const finished = (op: string) =>
    after((event) => event.type === 'step-finished' && event.op === op);
  const outcome = (status: Outcome['status']) =>
    after((event) => event.type === 'outcome' && event.outcome.status === status);
  return [
    started('build-1'), finished('check-1'), started('review-1'), started('build-2'),
    started('review-2'), outcome('reviewed-locally'), outcome('paused'), outcome('ready'),
    outcome('blocked'),
  ];
}

/** Whoever the log gives the next agent step to, or whoever an outcome waits for. */
function nextActorAfter(events: readonly RunEvent[], end: number): MemberRole | null {
  const last = events[end - 1];
  // Pending checks finish by themselves. Every other outcome here waits for a person
  if (last?.type === 'outcome') return last.outcome.status === 'paused' ? null : 'boss';
  for (const event of events.slice(end - 1)) {
    if (event.type !== 'step-started') continue;
    if (event.step.kind === 'build') return 'builder';
    if (event.step.kind === 'review') return 'reviewer';
  }
  return null;
}

/** "src/outdated.js:2: Two different …" */
function parseFinding(finding: string): { path: string; line: number; text: string } {
  const [, path, line, text] = /^(.+?):(\d+): (.*)$/s.exec(finding) ?? [];
  return { path: path ?? '', line: Number(line), text: text ?? finding };
}

const linesOf = (text: string) => text.replace(/\n$/, '').split('\n');

function plainFile(path: string, text: string, marked?: number): CodeFile {
  return {
    path,
    lines: linesOf(text).map((line, i) => ({
      number: i + 1,
      text: line,
      kind: i + 1 === marked ? 'marked' : 'same',
    })),
  };
}

/** Enough for two small versions of a file: what went, then what came. */
function changedLines(path: string, before: string, after: string): CodeFile {
  const [old, fresh] = [linesOf(before), linesOf(after)];
  const only = (lines: string[], other: string[], kind: CodeLine['kind']): CodeLine[] =>
    lines.filter((line) => !other.includes(line)).map((text) => ({ number: null, text, kind }));
  return { path, lines: [...only(old, fresh, 'removed'), ...only(fresh, old, 'added')] };
}

export function storySteps({ events, code }: Recording): StoryStep[] {
  const ends = stepEnds(events);
  const textOf = (sha: string | null, path: string) =>
    code.find((entry) => entry.sha === sha)?.files.find((file) => file.path === path)?.text ?? '';

  const end = replay(events);
  const { job } = end;
  const [first, second] = end.rounds;
  const firstSha = first?.headSha ?? null;
  const secondSha = second?.headSha ?? null;
  const rawFinding = first?.review?.findings[0] ?? '';
  const finding = parseFinding(rawFinding);
  const source = finding.path;
  const tests = code[0]?.files.find((file) => file.path !== source)?.path ?? '';
  const title = titleOf(events[0]);

  return STEP_IDS.map((id, i): StoryStep => {
    const state = replay(events.slice(0, ends[i]));
    const part = events.slice(ends[i - 1] ?? 0, ends[i]);
    const last = part.at(-1);
    const outcome = last?.type === 'outcome' ? last.outcome : null;
    const headSha = state.rounds.at(-1)?.headSha ?? null;
    const baseSha = state.observation?.baseSha ?? job.baseSha;
    const nextActor = nextActorAfter(events, ends[i]!);
    const checks = 'Unit tests passed in the sandbox';
    const shared = { id, headSha, baseSha, nextActor, events: part };

    const step = ((): Omit<StoryStep, keyof typeof shared | 'view'> => {
      switch (id) {
        case 'task':
          return {
            label: 'Task',
            title: 'The builder gets a small task',
            text: 'A review only counts for the commit that was reviewed. If a new commit arrives, the office should say so.',
            status: 'building',
            nextAction: 'Builder writes the first version.',
            facts: [
              { label: 'Task', value: `${job.task}: ${title}` },
              { label: 'Repository', value: `${job.repo} (made up)` },
              { label: 'Starts from commit', value: job.startSha },
            ],
            exhibit: { kind: 'goal', task: title, goal: job.doneWhen ?? '' },
          };
        case 'built':
          return {
            label: 'Built',
            title: 'The first version passes its tests',
            text: 'Everything is green. Read line 2 before you go on. Would you have let it through?',
            status: 'checked',
            nextAction: 'Reviewer reads this exact commit.',
            facts: [
              { label: 'Commit', value: headSha ?? '' },
              { label: 'Check', value: checks },
            ],
            exhibit: {
              kind: 'code',
              checks,
              files: [plainFile(source, textOf(firstSha, source))],
              tests: plainFile(tests, textOf(firstSha, tests)),
            },
          };
        case 'review':
          return {
            label: 'Review',
            title: 'A separate reviewer reads that exact commit',
            text: 'The reviewer starts fresh. It gets the task and the code, not the builder’s conversation.',
            status: 'in-review',
            nextAction: 'Reviewer decides: approve, or ask for changes.',
            facts: [
              { label: 'Commit in review', value: headSha ?? '' },
              { label: 'Compared with main at', value: baseSha },
            ],
            exhibit: { kind: 'code', checks, files: [plainFile(source, textOf(firstSha, source))] },
          };
        case 'rejected':
          return {
            label: 'Rejected',
            title: 'The reviewer finds what the tests missed',
            text: 'The code compares only seven characters of a 40-character ID. An old review could pass for a new one, and no test tried that.',
            status: 'changes',
            nextAction: 'Builder gets the finding and fixes it. You don’t need to do anything.',
            facts: [
              { label: 'Commit', value: headSha ?? '' },
              { label: 'Check', value: checks },
              { label: 'Decision', value: first?.review?.verdict ?? '' },
              { label: 'Finding', value: rawFinding },
            ],
            exhibit: {
              kind: 'code',
              checks,
              files: [plainFile(source, textOf(firstSha, source), finding.line)],
              finding: { where: `Reviewer, on line ${finding.line}`, text: finding.text },
            },
          };
        case 'fixed':
          return {
            label: 'Fixed',
            title: 'The finding went straight back, and the builder fixed it',
            text: 'Now the whole ID is compared, and a new test covers the case. That makes a new commit, so the old review can’t count for it.',
            status: 'in-review',
            nextAction: 'Reviewer reads the new commit.',
            facts: [
              { label: 'New commit', value: headSha ?? '' },
              { label: 'Rejected commit', value: firstSha ?? '' },
              { label: 'Check', value: checks },
            ],
            exhibit: {
              kind: 'code',
              checks,
              files: [source, tests].map((path) =>
                changedLines(path, textOf(firstSha, path), textOf(secondSha, path)),
              ),
            },
          };
        case 'approved':
          return {
            label: 'Approved',
            title: 'The second review approves exactly this commit',
            text: 'The approval names one commit and nothing else. It was never published, so the next step belongs to a person.',
            status: 'reviewed-locally',
            nextAction: 'You publish the branch and open a pull request.',
            facts: [
              { label: 'Approved commit', value: headSha ?? '' },
              { label: 'Decision', value: second?.review?.verdict ?? '' },
              { label: 'Runner’s result', value: outcome?.reason ?? '' },
            ],
            exhibit: conditions(state, 'not-published', job.baseSha),
          };
        case 'published':
          return {
            label: 'Published',
            title: 'You published it. Its required check is still running.',
            text: 'The pull request holds the approved commit. Until its check has finished, nobody is asked for anything.',
            status: 'paused',
            nextAction: 'Nobody. The check has to finish first.',
            facts: [
              { label: 'Pull request', value: `#${state.observation?.pr} (simulated)` },
              { label: 'Its commit', value: headSha ?? '' },
              // The log only shows that the commit is on GitHub at the next look
              { label: 'Published by', value: NAMES.boss, inferred: true },
              { label: 'Runner’s result', value: outcome?.reason ?? '' },
            ],
            exhibit: conditions(state, 'published', job.baseSha),
          };
        case 'was-ready':
          return {
            label: 'Was ready',
            title: 'For a moment, everything matched',
            text: 'This is the only point in the run where a merge was worth considering. The office never merges by itself.',
            status: 'ready',
            nextAction: 'You decide about the merge.',
            facts: [
              { label: 'Approved commit', value: outcome?.approvedSha ?? '' },
              { label: 'main at', value: baseSha },
              { label: 'Runner’s result', value: outcome?.reason ?? '' },
            ],
            exhibit: conditions(state, 'published', job.baseSha),
          };
        case 'outdated':
          return {
            label: 'Outdated',
            title: 'Then main moved, and the approval stopped counting',
            text: 'The approved commit is still the same. But another change landed on main, and nobody has checked or reviewed the two together.',
            status: 'blocked',
            nextAction: 'You ask for new checks and a new review.',
            facts: [
              { label: 'Approved commit, unchanged', value: outcome?.reviewedSha ?? '' },
              { label: 'main was at', value: job.baseSha },
              { label: 'main is at', value: baseSha },
              { label: 'Runner’s result', value: outcome?.reason ?? '' },
            ],
            exhibit: conditions(state, 'published', job.baseSha),
          };
      }
    })();

    step.facts.push({
      label: 'Acts next',
      value: nextActor ? NAMES[nextActor] : 'Nobody',
      inferred: true,
    });
    return { ...shared, ...step, view: viewOf({ ...shared, ...step }, job.task, title, state) };
  });
}

function titleOf(event: RunEvent | undefined): string {
  const details = event?.type === 'run-started' ? event.details : null;
  return (details as { title?: string } | null)?.title ?? '';
}

/** The same four conditions in every late step, so the one that changes stands out. */
function conditions(
  { observation, rounds }: RunState,
  place: 'not-published' | 'published',
  reviewedBase: string,
): Exhibit {
  const approved = rounds.at(-1)?.headSha;
  const published = place === 'published' && observation?.headSha === approved;
  const moved = observation?.baseSha !== reviewedBase;
  const check = published ? observation?.checks : undefined;
  return {
    kind: 'conditions',
    conditions: [
      { state: 'yes', text: 'The reviewer approved this commit', detail: shortSha(approved) },
      published
        ? { state: 'yes', text: 'The pull request holds the same commit', detail: shortSha(observation?.headSha) }
        : { state: 'waiting', text: 'There is no pull request yet', detail: '' },
      check === 'pass'
        ? moved
          ? { state: 'old', text: 'Its check passed, but with the old main', detail: 'needs a new run' }
          : { state: 'yes', text: 'Its required check passed', detail: '' }
        : { state: 'waiting', text: published ? 'Its required check is running' : 'No required check has run', detail: '' },
      moved
        ? {
            state: 'no',
            text: 'main has moved since the review',
            detail: `${shortSha(reviewedBase)} → ${shortSha(observation?.baseSha)}`,
          }
        : { state: 'yes', text: 'main is where it was at the review', detail: shortSha(reviewedBase) },
    ],
  };
}

type Look = Partial<Pick<DeskView, 'roomBubble' | 'activity' | 'lampColor' | 'lampLabel' | 'nextRole'>>;
const PASS: Look = { lampColor: 'green', lampLabel: 'Pass' };
const NOTHING = 'No action for you';

/** How each step looks in the room. */
const ROOM: Record<
  StepId,
  { builder: Look; reviewer: Look; table: string; boss: string; folder: Omit<Handoff, 'label'> }
> = {
  task: {
    builder: { roomBubble: 'Writing it', activity: 'typing' },
    reviewer: { roomBubble: 'Nothing to review' },
    table: '',
    boss: NOTHING,
    folder: { at: 'builder', mark: null },
  },
  built: {
    builder: { roomBubble: 'Tests pass. Done?', ...PASS },
    reviewer: { roomBubble: 'I’m next' },
    table: '',
    boss: NOTHING,
    folder: { at: 'builder', mark: null },
  },
  review: {
    builder: { roomBubble: 'Waiting for the review', ...PASS },
    reviewer: { roomBubble: 'At the table', activity: 'walking-to-review' },
    table: 'Reading every line',
    boss: NOTHING,
    folder: { at: 'meeting-table', mark: null },
  },
  rejected: {
    builder: { roomBubble: 'Fixing 1 finding', activity: 'typing', ...PASS },
    reviewer: { roomBubble: 'No. Look at line 2', nextRole: 'reviewer' },
    table: '',
    boss: NOTHING,
    folder: { at: 'builder', mark: 'changes' },
  },
  fixed: {
    builder: { roomBubble: 'Fixed. New commit', ...PASS },
    reviewer: { roomBubble: 'At the table', activity: 'walking-to-review' },
    table: 'Second review',
    boss: NOTHING,
    folder: { at: 'meeting-table', mark: null },
  },
  approved: {
    builder: { roomBubble: 'Waiting for you', ...PASS },
    reviewer: { roomBubble: 'Yes, this commit', nextRole: 'reviewer' },
    table: '',
    boss: 'Your turn: publish it',
    folder: { at: 'boss-office', mark: 'approved' },
  },
  published: {
    builder: { roomBubble: 'Check is running', lampColor: 'amber', lampLabel: 'Pending' },
    reviewer: { roomBubble: 'Nothing to review' },
    table: '',
    boss: NOTHING,
    folder: { at: 'boss-office', mark: 'waiting' },
  },
  'was-ready': {
    builder: { roomBubble: 'Waiting for you', ...PASS },
    reviewer: { roomBubble: 'Nothing to review' },
    table: '',
    boss: 'Your turn: merge or not',
    folder: { at: 'boss-office', mark: 'approved' },
  },
  outdated: {
    builder: { roomBubble: 'Waiting for you', lampColor: 'grey', lampLabel: 'Unknown' },
    reviewer: { roomBubble: 'My review is outdated' },
    table: '',
    boss: 'Your turn: review again',
    folder: { at: 'boss-office', mark: 'outdated' },
  },
};

/**
 * The room and the text view draw this. The live office's task rules stay out of it: they
 * read a mailbox, and this story has facts that no mailbox holds.
 */
function viewOf(
  step: Omit<StoryStep, 'view'>,
  task: string,
  title: string,
  { observation }: RunState,
): OfficeView {
  const verified = '2027-01-01T00:00:00Z';
  const view = deriveOfficeView({
    id: 'replay',
    label: 'Simulated replay',
    description: '',
    repo: '',
    repoUrl: '',
    team: TEAM,
    desks: [...desksFor(TEAM)],
    refresh: { status: 'ok', lastVerifiedAt: verified, snapshotAt: verified },
    tasks: [],
  });
  const { id, nextActor, nextAction, headSha } = step;
  const room = ROOM[id];
  const looks: Record<string, Look> = {
    builder: room.builder,
    astra: room.reviewer,
    'meeting-table': { roomBubble: room.table },
    'boss-office': { roomBubble: room.boss },
  };
  const desks = view.desks.map((desk): DeskView => ({
    ...desk,
    label: desk.deskId === 'boss-office' ? 'Your office' : desk.label,
    statusLabel: null,
    nextAction,
    nextPerson: nextActor ? NAMES[nextActor] : 'Nobody',
    // Colours the bubble of whoever acts or just decided
    nextRole: nextActor && DESK_OF[nextActor] === desk.deskId ? nextActor : null,
    ...looks[desk.deskId],
  }));
  const item: QueueItem = {
    taskId: task,
    title,
    deskId: 'builder',
    nextAction,
    nextPerson: nextActor ? NAMES[nextActor] : 'Nobody',
    since: verified,
    prNumber: observation?.pr ?? null,
  };
  return {
    ...view,
    desks,
    desksById: Object.fromEntries(desks.map((desk) => [desk.deskId, desk])) as OfficeView['desksById'],
    waitingForAstra: nextActor === 'reviewer' ? [item] : [],
    readyToInspect: step.status === 'ready' ? [item] : [],
    decisionsNeeded: nextActor === 'boss' && step.status !== 'ready' ? [item] : [],
    handoff: { ...room.folder, label: headSha ? shortSha(headSha) : task },
  };
}
