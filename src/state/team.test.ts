import { describe, expect, it } from 'vitest';
import { desksFor, findDecider, PILOT_TEAM, teamIssue } from './team';
import type { MemberRole, TeamMember } from './types';

const rin: TeamMember = { id: 'qa-7', name: 'Rin', role: 'reviewer' };
const maya: TeamMember = { id: 'lead', name: 'Maya', role: 'boss' };
const builder = (id: string, name = 'Sam'): TeamMember => ({ id, name, role: 'builder' });

describe('teamIssue', () => {
  it('accepts the pilot team, a team without builders and people who share a name', () => {
    expect(teamIssue(PILOT_TEAM)).toBeNull();
    expect(teamIssue([rin, maya])).toBeNull();
    expect(teamIssue([builder('a'), builder('b'), rin, maya])).toBeNull();
  });

  it.each([
    ['a repeated ID', [builder('qa-7'), rin, maya], 'more than once'],
    ['an ID that leaves its folder', [builder('../x'), rin, maya], 'not a valid ID'],
    ['an ID with a slash', [builder('a/b'), rin, maya], 'not a valid ID'],
    ['capital letters', [builder('Sam'), rin, maya], 'not a valid ID'],
    ['a place as ID', [builder('boss-office'), rin, maya], 'reserved'],
    ['an empty name', [builder('a', '  '), rin, maya], 'no name'],
    ['an unknown role', [{ ...rin, id: 'x', role: 'guest' as MemberRole }, rin, maya], 'unknown role'],
    ['no reviewer', [builder('a'), maya], 'exactly one reviewer, not 0'],
    ['two reviewers', [rin, { ...rin, id: 'qa-8' }, maya], 'exactly one reviewer, not 2'],
    ['no boss', [rin], 'exactly one boss, not 0'],
  ])('refuses %s', (_, team, reason) => {
    expect(teamIssue(team)).toContain(reason);
  });
});

describe('findDecider', () => {
  it('accepts IDs, and pilot names only while that ID is on the team', () => {
    expect(findDecider(PILOT_TEAM, 'yuvaraj')?.name).toBe('Yuvaraj');
    expect(findDecider(PILOT_TEAM, 'Second builder')?.id).toBe('second-builder');
    expect(findDecider([rin, maya], 'Astra')).toBeUndefined();
    // Any other name could change or be shared, so it identifies nobody
    expect(findDecider([rin, maya], 'Maya')).toBeUndefined();
  });
});

describe('desksFor', () => {
  it('gives every builder and the reviewer a desk under their ID', () => {
    const desks = desksFor([rin, maya, builder('a'), builder('b'), builder('c')]);
    expect(desks.map(({ id }) => id)).toEqual([
      'a', 'b', 'c', 'qa-7', 'meeting-table', 'boss-office',
    ]);
    expect(desks.at(-1)).toMatchObject({ label: "Boss's office", occupant: 'Maya' });
  });

  it('keeps the pilot desks when no team is configured', () => {
    expect(desksFor(undefined).map(({ label, enabled }) => [label, enabled])).toEqual([
      ['Builder', true],
      ['Second builder', false],
      ['Astra', true],
      ['Meeting table', true],
      ["Boss's office", true],
    ]);
  });
});
