import { expect, it } from 'vitest';
import { desksFor } from '../state/team';
import type { TeamMember } from '../state/types';
import { deriveOfficeView } from '../state/view';
import { FIXTURES } from '../state/fixtures';
import { seatDesks } from './seats';

const reviewer: TeamMember = { id: 'qa-7', name: 'Rin', role: 'reviewer' };
const boss: TeamMember = { id: 'lead', name: 'Maya', role: 'boss' };
const builders = ['a', 'b', 'c'].map(
  (id): TeamMember => ({ id, name: 'Sam', role: 'builder' }),
);

function seats(team?: TeamMember[]) {
  const { desks } = deriveOfficeView({
    ...FIXTURES[0]!,
    tasks: [],
    team,
    desks: [...desksFor(team)],
  });
  return Object.values(seatDesks(desks)).map((desk) => desk?.deskId);
}

it('seats people by role, whatever their IDs', () => {
  expect(seats()).toEqual([
    'builder', 'second-builder', 'astra', 'meeting-table', 'boss-office',
  ]);
  expect(seats([reviewer, boss, ...builders])).toEqual([
    'a', 'b', 'qa-7', 'meeting-table', 'boss-office',
  ]);
});

it('leaves the builder seats free without builders', () => {
  expect(seats([reviewer, boss]).slice(0, 3)).toEqual([undefined, undefined, 'qa-7']);
});
