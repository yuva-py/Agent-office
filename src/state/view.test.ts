import { describe, expect, it } from 'vitest';
import { FIXTURES, getFixtureById } from './fixtures';
import type { OfficeState } from './types';
import { deriveOfficeView, formatDuration, formatUtcTime } from './view';

function cloneFixture(id: string): OfficeState {
  return structuredClone(getFixtureById(id));
}

describe('deriveOfficeView — all 4 M0b fixtures', () => {
  it('exposes all 4 required fixtures', () => {
    expect(FIXTURES).toHaveLength(4);
    expect(FIXTURES.map((f) => f.id)).toEqual([
      'builder-working',
      'new-push-after-approval',
      'blocked-decision',
      'refresh-failed',
    ]);
  });

  it('Fixture 1: Builder working on T-004 (test failure) + merged T-003 missing lesson', () => {
    const view = deriveOfficeView(getFixtureById('builder-working'));

    expect(view.stale).toBe(false);
    expect(view.queueUnavailable).toBe(false);
    expect(view.lastVerifiedUtc).toBe('10:15 UTC');

    // Builder desk: failing check goes back to Builder with red lamp
    const builder = view.desksById['builder']!;
    expect(builder.nextAction).toBe(
      'Empty history failed on c08eb91. Open test log.',
    );
    expect(builder.lampColor).toBe('red');
    expect(builder.lampLabel).toBe('Fail');
    expect(builder.nextPerson).toBe('Builder');
    expect(builder.activity).toBe('typing');

    // Second builder desk: Yuvaraj must act, so Second builder shows a waiting-for line
    const second = view.desksById['second-builder']!;
    expect(second.nextAction).toBe(
      'Waiting for Yuvaraj to record the lesson for PR #14.',
    );
    expect(second.lampColor).toBe('green');
    expect(second.lampLabel).toBe('Pass');
    expect(second.nextPerson).toBe('Yuvaraj');

    // Astra & meeting table: no reviews waiting -> Available (no test lamp)
    expect(view.waitingForAstra).toHaveLength(0);
    expect(view.desksById['astra']!.nextPerson).toBe('None');
    expect(view.desksById['astra']!.lampColor).toBeNull();
    expect(view.desksById['astra']!.statusLabel).toBe('Available');
    expect(view.desksById['meeting-table'].nextAction).toBe(
      'No tasks waiting for Astra.',
    );
    expect(view.desksById['meeting-table'].lampColor).toBeNull();

    // Boss's office: owns the lesson action line, never shows a test lamp
    expect(view.readyToInspect).toHaveLength(0);
    expect(view.decisionsNeeded).toHaveLength(1);
    expect(view.decisionsNeeded[0]?.taskId).toBe('T-003');
    expect(view.desksById['boss-office'].nextAction).toBe(
      'PR #14 merged. Record the lesson.',
    );
    expect(view.desksById['boss-office'].nextPerson).toBe('Yuvaraj');
    expect(view.desksById['boss-office'].lampColor).toBeNull();
  });

  it('Fixture 2: New push after Astra approved cancels old approval and routes next step to Astra', () => {
    const view = deriveOfficeView(getFixtureById('new-push-after-approval'));

    expect(view.stale).toBe(false);
    expect(view.queueUnavailable).toBe(false);

    // Builder desk shows a waiting-for line while Astra owns the review
    const builder = view.desksById['builder']!;
    expect(builder.nextAction).toBe("Waiting for Astra's review of c08eb91.");
    expect(builder.lampColor).toBe('green');
    expect(builder.lampLabel).toBe('Pass');
    expect(builder.nextPerson).toBe('Astra');
    expect(builder.activity).toBe('idle');

    // Old approval stays visible as history
    expect(builder.approval.status).toBe('superseded-by-push');
    expect(builder.approval.latestApproved?.headSha).toContain('7aa31c2');

    // Only Astra desk & meeting table carry the review action line
    const astra = view.desksById['astra']!;
    expect(astra.nextAction).toBe('Astra reviewed 7aa31c2. Review c08eb91.');
    expect(astra.nextPerson).toBe('Astra');
    expect(astra.lampColor).toBe('green');
    expect(astra.activity).toBe('walking-to-review');

    const meeting = view.desksById['meeting-table'];
    expect(meeting.nextAction).toBe('Astra reviewed 7aa31c2. Review c08eb91.');
    expect(meeting.nextPerson).toBe('Astra');
    expect(view.waitingForAstra).toHaveLength(1);
    expect(view.waitingForAstra[0]?.taskId).toBe('T-004');

    // Second builder is disabled -> Not enabled, no test lamp
    expect(view.desksById['second-builder']!.nextPerson).toBe('None');
    expect(view.desksById['second-builder']!.lampColor).toBeNull();
    expect(view.desksById['second-builder']!.statusLabel).toBe('Not enabled');

    // Boss's office ready queue MUST be empty and show no test lamp
    expect(view.readyToInspect).toHaveLength(0);
    expect(view.decisionsNeeded).toHaveLength(0);
    expect(view.desksById['boss-office'].nextPerson).toBe('None');
    expect(view.desksById['boss-office'].lampColor).toBeNull();
  });

  it('Fixture 3: Blocked on a decision for Yuvaraj + approved PR ready to inspect', () => {
    const view = deriveOfficeView(getFixtureById('blocked-decision'));

    expect(view.stale).toBe(false);

    // Builder desk: waiting on Yuvaraj's decision (3h)
    const builder = view.desksById['builder']!;
    expect(builder.nextAction).toBe("Waiting for Yuvaraj's decision (3h).");
    expect(builder.nextPerson).toBe('Yuvaraj');
    expect(builder.activity).toBe('blocked');
    expect(builder.lampColor).toBe('green');
    expect(builder.lampLabel).toBe('Pass');

    // Second builder desk: waiting on Yuvaraj to inspect PR #19
    const second = view.desksById['second-builder']!;
    expect(second.nextAction).toBe('Waiting for Yuvaraj to inspect PR #19.');
    expect(second.nextPerson).toBe('Yuvaraj');
    expect(second.lampColor).toBe('green');
    expect(second.lampLabel).toBe('Pass');
    expect(second.approval.status).toBe('approved-current');

    // Boss's office owns both action lines in its queues, and has no test lamp
    expect(view.readyToInspect).toHaveLength(1);
    expect(view.readyToInspect[0]?.taskId).toBe('T-005');
    expect(view.readyToInspect[0]?.nextAction).toBe(
      'PR #19 passes its required checks on 9d3e11a. Inspect on GitHub.',
    );
    expect(view.decisionsNeeded).toHaveLength(1);
    expect(view.decisionsNeeded[0]?.taskId).toBe('T-004');
    expect(view.decisionsNeeded[0]?.nextAction).toBe(
      'Compact or detailed empty desk? Waiting 3h.',
    );
    expect(view.desksById['boss-office'].nextPerson).toBe('Yuvaraj');
    expect(view.desksById['boss-office'].nextAction).toContain(
      '1 ready to inspect',
    );
    expect(view.desksById['boss-office'].nextAction).toContain(
      '1 decision needed',
    );
    expect(view.desksById['boss-office'].lampColor).toBeNull();
  });

  it('Fixture 4: Refresh failed shows Last verified at HH:MM UTC and marks queues unavailable', () => {
    const view = deriveOfficeView(getFixtureById('refresh-failed'));

    expect(view.stale).toBe(true);
    expect(view.queueUnavailable).toBe(true);
    expect(view.lastVerifiedUtc).toBe('10:42 UTC');
    expect(view.readyToInspect).toHaveLength(0);
    expect(view.decisionsNeeded).toHaveLength(0);
    expect(view.waitingForAstra).toHaveLength(0);

    // Every station reports unknown state; Boss's office still never shows a test lamp
    for (const desk of view.desks) {
      expect(desk.nextAction).toBe(
        'Last verified at 10:42 UTC. Current state unknown.',
      );
      expect(desk.nextPerson).toBe('Viewer');
      expect(desk.stale).toBe(true);
      if (desk.deskId === 'boss-office') {
        expect(desk.lampColor).toBeNull();
        expect(desk.lampLabel).toBeNull();
      } else {
        expect(desk.lampColor).toBe('grey');
        expect(desk.lampLabel).toBe('Unknown');
      }
    }
  });
});

describe('deriveOfficeView — queue honesty & edge rules from SPEC-v0.4', () => {
  it('later CHANGES verdict beats an earlier APPROVED verdict on the same head', () => {
    const state = cloneFixture('blocked-decision');
    const task = state.tasks.find((t) => t.id === 'T-005')!;
    task.verdicts.push({
      task: 'T-005',
      sequence: 3,
      kind: 'code',
      verdict: 'CHANGES',
      pr: 19,
      headSha: task.pr!.headSha,
      planRevision: 'p1',
      reviewer: 'astra',
      publishedBy: 'yuvaraj',
      at: '2026-12-30T10:15:00Z',
      note: 'Need high-contrast fallback.',
    });

    const view = deriveOfficeView(state);
    const second = view.desksById['second-builder']!;
    expect(second.approval.status).toBe('overridden-by-changes');
    expect(second.nextPerson).toBe('Second builder');
    expect(second.nextAction).toContain('Astra requested changes on 9d3e11a');
    expect(view.readyToInspect).toHaveLength(0);
  });

  it('approved head whose latest check fails routes back to builder and empties ready queue', () => {
    const state = cloneFixture('blocked-decision');
    const task = state.tasks.find((t) => t.id === 'T-005')!;
    task.checks[1] = { name: 'Acceptance tests', status: 'fail' };

    const view = deriveOfficeView(state);
    const second = view.desksById['second-builder']!;
    expect(second.lampColor).toBe('red');
    expect(second.lampLabel).toBe('Fail');
    expect(second.nextPerson).toBe('Second builder');
    expect(second.nextAction).toBe(
      'Acceptance tests failed on 9d3e11a. Open test log.',
    );
    expect(view.readyToInspect).toHaveLength(0);
  });

  it('shows quiet clock after 24 hours without a commit', () => {
    const state = cloneFixture('builder-working');
    const task = state.tasks.find((t) => t.id === 'T-004')!;
    task.latestCommit!.at = '2026-12-29T08:00:00Z'; // 26h15m before 2026-12-30T10:15:00Z

    const view = deriveOfficeView(state);
    expect(view.desksById['builder']!.quietClock).toBe(true);
    expect(view.desksById['builder']!.quietHours).toBe(26);
  });

  it('flags invalid board records and keeps them out of queues', () => {
    const state = cloneFixture('blocked-decision');
    const task = state.tasks.find((t) => t.id === 'T-004')!;
    task.blocker = null; // clashing: stage === 'blocked' with no blocker

    const view = deriveOfficeView(state);
    expect(view.flaggedTasks).toHaveLength(1);
    expect(view.flaggedTasks[0]?.taskId).toBe('T-004');
    expect(view.decisionsNeeded).toHaveLength(0);
    expect(view.desksById['builder']!.flaggedInvalid).toBe(true);
    expect(view.desksById['builder']!.lampColor).toBe('grey');
  });

  it('orders waiting-for-Astra tasks in request order (oldest first)', () => {
    const state = cloneFixture('new-push-after-approval');
    state.tasks.push({
      id: 'T-006',
      title: 'Add fixture validator',
      owner: 'second-builder',
      stage: 'review',
      branch: 'task/T-006-validator',
      pr: {
        number: 20,
        url: 'https://github.com/yuvaraj/agent-office/pull/20',
        headSha: '11223344556677889900aabbccddeeff00112233',
        baseBranch: 'main',
        draft: false,
        mergeable: true,
        merged: false,
      },
      doneWhen: 'Rejects malformed fixture records.',
      blocker: null,
      latestCommit: {
        sha: '11223344556677889900aabbccddeeff00112233',
        message: 'Validate required board fields',
        author: 'Sam Okafor',
        at: '2026-12-30T09:00:00Z',
      },
      checks: [{ name: 'Unit tests', status: 'pass' }],
      verdicts: [],
      startedAt: '2026-12-30T08:30:00Z',
      reviewRequestedAt: '2026-12-30T09:05:00Z', // earlier than T-004's 10:22:00Z
    });

    const view = deriveOfficeView(state);
    expect(view.waitingForAstra.map((i) => i.taskId)).toEqual([
      'T-006',
      'T-004',
    ]);
    expect(view.desksById['meeting-table'].nextAction).toBe(
      '2 tasks waiting for Astra. Next: T-006.',
    );
  });

  it('keeps draft PRs and pending checks out of ready-to-inspect queue', () => {
    const state = cloneFixture('blocked-decision');
    const task = state.tasks.find((t) => t.id === 'T-005')!;
    task.checks[0] = { name: 'Unit tests', status: 'pending' };

    const pendingView = deriveOfficeView(state);
    expect(pendingView.readyToInspect).toHaveLength(0);
    expect(pendingView.desksById['second-builder']!.lampColor).toBe('amber');
    expect(pendingView.desksById['second-builder']!.lampLabel).toBe('Pending');

    task.checks[0] = { name: 'Unit tests', status: 'pass' };
    task.pr!.draft = true;
    const draftView = deriveOfficeView(state);
    expect(draftView.readyToInspect).toHaveLength(0);
    expect(draftView.desksById['second-builder']!.nextAction).toContain('draft');
  });

  it('formats UTC times and relative durations deterministically', () => {
    expect(formatUtcTime('2026-12-30T07:05:00Z')).toBe('07:05 UTC');
    expect(formatDuration('2026-12-30T07:30:00Z', '2026-12-30T10:30:00Z')).toBe(
      '3h',
    );
    expect(formatDuration('2026-12-30T10:05:00Z', '2026-12-30T10:30:00Z')).toBe(
      '25m',
    );
  });
});

describe('deriveOfficeView — distinct per-desk lines & lamps only where tests exist', () => {
  it('gives the action line only to the actor who must act and a waiting-for line to everyone else', () => {
    // 1. Waiting on Astra after new push
    const pushView = deriveOfficeView(getFixtureById('new-push-after-approval'));
    expect(pushView.desksById['astra']!.nextAction).toBe(
      'Astra reviewed 7aa31c2. Review c08eb91.',
    );
    expect(pushView.desksById['meeting-table'].nextAction).toBe(
      'Astra reviewed 7aa31c2. Review c08eb91.',
    );
    expect(pushView.desksById['builder']!.nextAction).toBe(
      "Waiting for Astra's review of c08eb91.",
    );
    expect(pushView.desksById['builder']!.nextAction).not.toBe(
      pushView.desksById['astra']!.nextAction,
    );

    // 2. Waiting on Yuvaraj (decision + inspection)
    const blockedView = deriveOfficeView(getFixtureById('blocked-decision'));
    expect(blockedView.desksById['builder']!.nextAction).toMatch(/^Waiting for Yuvaraj/);
    expect(blockedView.desksById['second-builder']!.nextAction).toMatch(
      /^Waiting for Yuvaraj/,
    );
    expect(blockedView.decisionsNeeded[0]?.nextAction).toBe(
      'Compact or detailed empty desk? Waiting 3h.',
    );
    expect(blockedView.readyToInspect[0]?.nextAction).toBe(
      'PR #19 passes its required checks on 9d3e11a. Inspect on GitHub.',
    );

    // 3. Initial review stage -> Astra gets Review action, Builder gets Waiting for Astra
    const reviewState = cloneFixture('builder-working');
    const t004 = reviewState.tasks.find((t) => t.id === 'T-004')!;
    t004.stage = 'review';
    t004.checks = [{ name: 'Unit tests', status: 'pass' }];
    const reviewView = deriveOfficeView(reviewState);
    expect(reviewView.desksById['astra']!.nextAction).toBe(
      'Review PR #18 on c08eb91.',
    );
    expect(reviewView.desksById['meeting-table'].nextAction).toBe(
      'Review PR #18 on c08eb91.',
    );
    expect(reviewView.desksById['builder']!.nextAction).toBe(
      "Waiting for Astra's review of c08eb91.",
    );
  });

  it('shows lamps only where tests exist: none on Boss, Available/Not enabled on idle desks, grey Unknown only for missing test results', () => {
    // Idle enabled desk -> Available, no lamp
    const f1 = deriveOfficeView(getFixtureById('builder-working'));
    expect(f1.desksById['boss-office'].lampColor).toBeNull();
    expect(f1.desksById['boss-office'].lampLabel).toBeNull();
    expect(f1.desksById['astra']!.lampColor).toBeNull();
    expect(f1.desksById['astra']!.statusLabel).toBe('Available');

    // Disabled desk -> Not enabled, no lamp
    const f2 = deriveOfficeView(getFixtureById('new-push-after-approval'));
    expect(f2.desksById['second-builder']!.lampColor).toBeNull();
    expect(f2.desksById['second-builder']!.statusLabel).toBe('Not enabled');
    expect(f2.desksById['boss-office'].lampColor).toBeNull();

    // Task with missing check results -> grey Unknown lamp
    const missingChecksState = cloneFixture('builder-working');
    const t004 = missingChecksState.tasks.find((t) => t.id === 'T-004')!;
    t004.checks = [];
    const missingView = deriveOfficeView(missingChecksState);
    expect(missingView.desksById['builder']!.lampColor).toBe('grey');
    expect(missingView.desksById['builder']!.lampLabel).toBe('Unknown');
    expect(missingView.desksById['builder']!.statusLabel).toBeNull();
  });
});

describe('deriveOfficeView — M1 review against SPEC-v0.4', () => {
  const HEAD_B = 'c08eb914d5f29c81a4e93017d8b41c2d9a81f004';

  /** T-005 from fixture 3: approved on its current head, passing, ready to inspect. */
  function readyTask() {
    const state = cloneFixture('blocked-decision');
    return { state, task: state.tasks.find((t) => t.id === 'T-005')! };
  }

  function addChanges(task: OfficeState['tasks'][number], headSha: string) {
    task.verdicts.push({
      task: task.id,
      sequence: 9,
      kind: 'code',
      verdict: 'CHANGES',
      pr: task.pr!.number,
      headSha,
      reviewer: 'astra',
      publishedBy: 'yuvaraj',
      at: '2026-12-30T10:15:00Z',
    });
  }

  it('asks Astra again when a push answers a CHANGES verdict', () => {
    const { state, task } = readyTask();
    addChanges(task, task.pr!.headSha);
    task.pr!.headSha = HEAD_B;
    task.stage = 'review';
    const view = deriveOfficeView(state);
    expect(view.readyToInspect).toHaveLength(0);
    expect(view.waitingForAstra[0]?.nextAction).toBe(
      'Astra reviewed 9d3e11a. Review c08eb91.',
    );
  });

  it('sends a first CHANGES verdict to the builder even if the board still says review', () => {
    const { state, task } = readyTask();
    task.verdicts = [];
    task.stage = 'review';
    addChanges(task, task.pr!.headSha);
    const view = deriveOfficeView(state);
    expect(view.waitingForAstra).toHaveLength(0);
    expect(view.desksById['second-builder']!.nextPerson).toBe('Second builder');
  });

  it('never counts an approval without a head, on a short head, or for another PR', () => {
    for (const edit of [
      { headSha: undefined },
      { headSha: '9' },
      { pr: 7 },
    ]) {
      const { state, task } = readyTask();
      expect(deriveOfficeView(state).readyToInspect).toHaveLength(1);
      task.verdicts = task.verdicts.map((v) => ({ ...v, ...edit }));
      expect(deriveOfficeView(state).readyToInspect).toHaveLength(0);
    }
  });

  it('gives a specific reason for a closed, conflicting, unknown or mistargeted PR', () => {
    const cases: [Partial<NonNullable<OfficeState['tasks'][number]['pr']>>, string][] = [
      [{ state: 'closed' }, 'closed without merging'],
      [{ mergeable: false }, 'merge conflicts'],
      [{ mergeable: null }, 'mergeability'],
      [{ mergeable: undefined }, 'mergeability'],
      [{ baseBranch: 'dev' }, 'not main'],
    ];
    for (const [edit, reason] of cases) {
      const { state, task } = readyTask();
      Object.assign(task.pr!, edit);
      const view = deriveOfficeView(state);
      expect(view.readyToInspect).toHaveLength(0);
      expect(view.desksById['second-builder']!.nextAction).toContain(reason);
    }
  });

  it('asks for the lesson once GitHub shows the merge, before the board catches up', () => {
    const { state, task } = readyTask();
    task.pr!.merged = true;
    const view = deriveOfficeView(state);
    expect(view.readyToInspect).toHaveLength(0);
    expect(view.decisionsNeeded.map((i) => i.nextAction)).toContain(
      'PR #19 merged. Record the lesson.',
    );
  });

  it('expects acceptance tests to fail before the plan is approved', () => {
    const state = cloneFixture('builder-working');
    state.tasks[0]!.stage = 'plan';
    state.tasks[0]!.verdicts = [];
    expect(deriveOfficeView(state).desksById['builder']!.nextPerson).toBe('Astra');
  });

  it('shows active work on a desk ahead of an older merged task', () => {
    const state = cloneFixture('builder-working');
    for (const task of state.tasks) task.owner = 'builder';
    state.tasks.reverse();
    expect(deriveOfficeView(state).desksById['builder']!.task?.id).toBe('T-004');
  });
});

describe('deriveOfficeView — last commit label', () => {
  it('gives every desk that shows a task the same label, and none to a desk without one', () => {
    const { desksById } = deriveOfficeView(
      getFixtureById('new-push-after-approval'),
    );
    const label =
      'c08eb91 — Trim trailing carriage return in commit subject line · Claude Code · 8m ago';
    expect(desksById['builder']!.lastCommitLabel).toBe(label);
    expect(desksById['astra']!.lastCommitLabel).toBe(label);
    expect(desksById['meeting-table'].lastCommitLabel).toBe(label);
    expect(desksById['second-builder']!.lastCommitLabel).toBeNull();
    expect(desksById['boss-office'].lastCommitLabel).toBeNull();
  });

  it('does not claim there are no commits when the record is flagged', () => {
    const state = cloneFixture('builder-working');
    const task = state.tasks.find((t) => t.id === 'T-004')!;
    task.latestCommit = null;
    task.recordIssue = 'PR #18 was not found';
    expect(deriveOfficeView(state).desksById['builder']!.lastCommitLabel).toBe(
      'Unknown',
    );
  });
});
