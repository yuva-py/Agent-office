import { describe, expect, it } from 'vitest';
import { getFixtureById } from './fixtures';
import { findPlanApproval, isOnHold, isWorkingStage, shaMatches } from './readiness';
import type { Task, Verdict } from './types';
import { deriveOfficeView } from './view';

const AT = '2026-12-30T09:55:00Z';
const PLAN: Verdict = {
  task: 'T-005', sequence: 1, kind: 'plan', verdict: 'PLAN_OK', planRevision: 'p1',
  reviewer: 'astra', publishedBy: 'yuvaraj', at: AT,
};

/** T-005 from the third sample: approved, passing and ready, until `change` touches it. */
function office(change: (task: Task) => void = () => {}) {
  const state = structuredClone(getFixtureById('blocked-decision'));
  state.tasks = state.tasks.filter(({ id }) => id === 'T-005');
  change(state.tasks[0]!);
  const view = deriveOfficeView(state);
  return { view, desk: view.desksById['second-builder']! };
}

const approvalOf = (task: Task) => task.verdicts.find(({ kind }) => kind === 'code')!;

describe('the shared rules', () => {
  it('compares commits in full', () => {
    const sha = 'a'.repeat(40);
    expect(shaMatches(sha, sha.toUpperCase())).toBe(true);
    expect(shaMatches(sha, `${'a'.repeat(39)}b`)).toBe(false);
    expect(shaMatches(sha, 'a'.repeat(7))).toBe(false);
    expect(shaMatches(undefined, undefined)).toBe(false);
  });

  it('takes any blocker as a hold, even an empty one', () => {
    expect(isOnHold({ stage: 'review', blocker: null })).toBe(false);
    expect(isOnHold({ stage: 'review', blocker: '' })).toBe(true);
    expect(isOnHold({ stage: 'review', blocker: {} })).toBe(true);
    expect(isOnHold({ stage: 'blocked', blocker: null })).toBe(true);
  });

  it('knows the stages in which work goes on', () => {
    const stages = ['todo', 'tests', 'plan', 'building', 'review', 'changes', 'blocked', 'merged', 'cancelled'];
    expect(stages.filter(isWorkingStage)).toEqual(['plan', 'building', 'review', 'changes']);
  });

  it('counts only the newest plan verdict, in any order', () => {
    const rejected: Verdict = { ...PLAN, sequence: 2, verdict: 'PLAN_CHANGES' };
    expect(findPlanApproval({ planRevision: 'p1', verdicts: [PLAN] })).toMatchObject({ revision: 'p1' });
    for (const verdicts of [[PLAN, rejected], [rejected, PLAN]]) {
      expect(findPlanApproval({ planRevision: 'p1', verdicts })).toHaveProperty('issue');
    }
    expect(findPlanApproval({ planRevision: undefined, verdicts: [{ ...PLAN, planRevision: undefined }] }))
      .toHaveProperty('issue');
  });
});

describe('what the office says when an approval is no longer enough', () => {
  it('names the target that an approval covers', () => {
    const { view, desk } = office();
    expect(view.readyToInspect).toHaveLength(1);
    expect(desk.approval.label).toBe('Approved on 9d3e11a for main at 5f0e83b by Astra');
  });

  it('asks the builder to take in a target that moved, and keeps both SHAs apart', () => {
    const { view, desk } = office((task) => {
      task.pr!.targetSha = `5f0e83b1${'0'.repeat(32)}`;
    });
    expect(view.readyToInspect).toEqual([]);
    expect(view.waitingForAstra).toEqual([]);
    expect(desk).toMatchObject({ nextRole: 'builder', nextPerson: 'Second builder' });
    expect(desk.nextAction).toBe(
      '9d3e11a was reviewed on 5f0e83b1c, but main is now at 5f0e83b10. Merge main into task/T-005-ready-badge and push for a new review.',
    );
    expect(desk.approval.label).toBe(
      'Approved 9d3e11a, but that covered 5f0e83b1c as the target, and main is now at 5f0e83b10',
    );
  });

  it.each<[string, (task: Task) => void, RegExp]>([
    ['the verdict names no target', (task) => { delete approvalOf(task).baseSha; }, /names no target commit/],
    ['there is no target branch', (task) => { task.pr!.targetSha = null; }, /main of PR #19 was not found/],
    ['the target was not read', (task) => { delete task.pr!.targetSha; }, /main of PR #19 was not found/],
  ])('asks the reviewer when %s', (_, change, line) => {
    const { view } = office(change);
    expect(view.readyToInspect).toEqual([]);
    expect(view.waitingForAstra).toMatchObject([{ taskId: 'T-005', nextPerson: 'Astra' }]);
    expect(view.desksById['astra']!.nextAction).toMatch(line);
    expect(view.desksById['astra']!.approval.status).toBe('target-unknown');
  });

  it.each<[string, (task: Task) => void, string, RegExp]>([
    ['a new revision has no verdict', (task) => { task.planRevision = 'p2'; },
      'reviewer', /^Waiting for Astra to review plan p2/],
    ['the approval is for the older plan', (task) => {
      task.planRevision = 'p2';
      task.verdicts.push({ ...PLAN, sequence: 3, planRevision: 'p2' });
    }, 'reviewer', /^Waiting for Astra to review 9d3e11a for plan p2/],
    ['the plan was rejected later', (task) => {
      task.verdicts.push({ ...PLAN, sequence: 3, verdict: 'PLAN_CHANGES' });
    }, 'builder', /^Revise plan for T-005/],
    ['a newer plan was rejected', (task) => {
      task.verdicts.push({ ...PLAN, sequence: 3, planRevision: 'p2', verdict: 'PLAN_CHANGES' });
    }, 'builder', /^Revise plan for T-005/],
    ['the board names no plan', (task) => { delete task.planRevision; },
      'boss', /^Waiting for Yuvaraj to correct the plan revision/],
    ['the board still names the older plan', (task) => {
      task.verdicts.push({ ...PLAN, sequence: 3, planRevision: 'p2' });
    }, 'boss', /^Waiting for Yuvaraj to correct the plan revision/],
    ['the new plan is being built', (task) => {
      task.stage = 'building';
      task.planRevision = 'p2';
      task.verdicts.push({ ...PLAN, sequence: 3, planRevision: 'p2' });
    }, 'builder', /^Working on T-005/],
    ['the board still says todo', (task) => { task.stage = 'todo'; },
      'boss', /^Waiting for Yuvaraj to correct the stage/],
    ['the board asks for tests', (task) => { task.stage = 'tests'; },
      'reviewer', /^Waiting for Astra's acceptance tests/],
  ])('sends the task on when %s', (_, change, role, line) => {
    const { view, desk } = office(change);
    expect(view.readyToInspect).toEqual([]);
    expect(desk.nextRole).toBe(role);
    expect(desk.nextAction).toMatch(line);
    expect(desk.approval.latestApproved?.headSha).toBe(desk.task!.pr!.headSha);
    expect(view.decisionsNeeded).toHaveLength(role === 'boss' ? 1 : 0);
    expect(view.waitingForAstra).toHaveLength(role === 'reviewer' ? 1 : 0);
  });

  it('leaves the approval as it is during a hold', () => {
    const blocker = { owner: 'yuvaraj', question: 'Ship today?', since: '2026-12-30T07:00:00Z' };
    const { view, desk } = office((task) => { task.blocker = blocker; });
    expect(view.readyToInspect).toEqual([]);
    expect(desk.approval.status).toBe('approved-current');
    expect(view.decisionsNeeded).toMatchObject([{ nextAction: expect.stringMatching(/^Ship today\? Waiting/) }]);
  });

  it('asks the boss about a hold that nobody on the team owns, and names who should decide', () => {
    const { view } = office((task) => {
      task.blocker = { owner: 'departed', question: 'Ship today?', since: AT };
    });
    expect(view.decisionsNeeded[0]!.nextAction).toMatch(/^Ship today\? departed should decide, but is not on the team\./);
  });

  it('flags a hold without a question in any unfinished stage', () => {
    const { view } = office((task) => {
      task.blocker = { owner: 'yuvaraj', question: '', since: AT };
    });
    expect(view.flaggedTasks).toHaveLength(1);
    expect(view.readyToInspect).toEqual([]);
  });

  it('shows held work on a desk ahead of a pending lesson', () => {
    const state = structuredClone(getFixtureById('blocked-decision'));
    const held = state.tasks.find(({ id }) => id === 'T-005')!;
    held.blocker = { owner: 'yuvaraj', question: 'Ship today?', since: AT };
    const merged = structuredClone(held);
    Object.assign(merged, { id: 'T-001', stage: 'merged', blocker: null });
    merged.pr!.merged = true;
    state.tasks = [merged, held];
    expect(deriveOfficeView(state).desksById['second-builder']!.task?.id).toBe('T-005');
  });

  it.each(['merged', 'closed'])('does not judge the target of a %s PR', (how) => {
    const { view, desk } = office((task) => {
      Object.assign(task.pr!, how === 'merged' ? { merged: true } : { state: 'closed' });
      delete task.pr!.targetSha;
      delete approvalOf(task).baseSha;
    });
    expect(view.readyToInspect).toEqual([]);
    expect(desk.approval.label).toBe('Approved on 9d3e11a by Astra');
    expect(desk.nextAction).toMatch(how === 'merged' ? /lesson/ : /closed without merging/);
  });
});
