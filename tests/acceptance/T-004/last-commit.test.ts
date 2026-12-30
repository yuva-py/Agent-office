import { describe, expect, it } from 'vitest';
import type { OfficeState, Task } from '../../../src/state/types';
import { deriveOfficeView, type OfficeView } from '../../../src/state/view';

// Builder: add CommitInfo.author (string) and DeskView.lastCommitLabel
// (the display string shared by the desk panel and its text-view row).
const commit = {
  sha: 'c08eb91a23456789012345678901234567890123',
  message: 'Fix the clock\r\n\r\nThis body must stay hidden.',
  author: 'Mira Chen',
  at: '2026-12-29T09:45:00Z',
};

function office(latestCommit: Task['latestCommit'] = commit): OfficeState {
  const snapshotAt = '2026-12-29T10:00:00Z';
  return {
    id: 'test', label: 'Office', description: '',
    repo: 'yuva-py/Agent-office', repoUrl: 'https://github.com/yuva-py/Agent-office',
    refresh: { status: 'ok', lastVerifiedAt: snapshotAt, snapshotAt },
    desks: [{
      id: 'builder', role: 'builder', label: 'Builder', occupant: 'Sam', enabled: true,
    }],
    tasks: [{
      id: 'T-004', title: 'Show the last commit', owner: 'builder', stage: 'tests',
      branch: 'task/T-004-last-commit', doneWhen: 'Show the latest commit.',
      startedAt: '2026-12-29T09:00:00Z', pr: null, blocker: null,
      latestCommit, checks: [], verdicts: [],
    }],
  };
}

function expectBothViews(view: OfficeView, label: string) {
  const row = view.desks.find(desk => desk.deskId === 'builder');
  expect(view.desksById.builder).toHaveProperty('lastCommitLabel', label);
  expect(row).toHaveProperty('lastCommitLabel', label);
}

describe('T-004 — Show the last commit', () => {
  it('shows the branch SHA, first line, author and age on the desk and in text', () => {
    expectBothViews(deriveOfficeView(office()), 'c08eb91 — Fix the clock · Mira Chen · 15m ago');
  });

  it('updates the age from the snapshot time when the commit is unchanged', () => {
    const state = office();
    state.refresh.snapshotAt = '2026-12-29T11:45:00Z';
    expectBothViews(deriveOfficeView(state), 'c08eb91 — Fix the clock · Mira Chen · 2h ago');
  });

  it('shows No commits yet on a verified empty branch', () => {
    expectBothViews(deriveOfficeView(office(null)), 'No commits yet');
  });

  it('hides the cached commit and reports the last verification after a failed refresh', () => {
    const state = office();
    state.refresh.status = 'failed';
    state.refresh.snapshotAt = '2026-12-29T10:05:00Z';
    const view = deriveOfficeView(state);
    expect(view.staleNotice).toBe('Last verified at 10:00 UTC. Current state unknown.');
    expect(view.desksById.builder.task).toBeNull();
    expectBothViews(view, 'Unknown');
  });
});
