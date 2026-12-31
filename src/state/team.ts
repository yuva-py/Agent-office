import type { Desk, MemberRole, TeamMember } from './types';

/** The team of an office that configures none. */
export const PILOT_TEAM: readonly TeamMember[] = [
  { id: 'builder', name: 'Builder', role: 'builder' },
  { id: 'second-builder', name: 'Second builder', role: 'builder' },
  { id: 'astra', name: 'Astra', role: 'reviewer' },
  { id: 'yuvaraj', name: 'Yuvaraj', role: 'boss' },
];

/** Blockers on existing boards name these people instead of their IDs. */
const PILOT_IDS = new Map(PILOT_TEAM.map(({ id, name }) => [name, id]));

const MEETING_TABLE: Desk = {
  id: 'meeting-table',
  label: 'Meeting table',
  occupant: 'Review queue',
  role: 'meeting-table',
  enabled: true,
};

const PILOT_DESKS: readonly Desk[] = [
  {
    id: 'builder',
    label: 'Builder',
    occupant: 'Claude Code',
    role: 'builder',
    enabled: true,
  },
  {
    id: 'second-builder',
    label: 'Second builder',
    occupant: 'Antigravity',
    role: 'builder',
    enabled: false,
  },
  {
    id: 'astra',
    label: 'Astra',
    occupant: 'Reviewer',
    role: 'reviewer',
    enabled: true,
  },
  MEETING_TABLE,
  bossOffice('Yuvaraj'),
];

const ROLES: readonly MemberRole[] = ['builder', 'reviewer', 'boss'];
// IDs become folder names in the mailbox and share the desk list with the two places
const SAFE_ID = /^[a-z0-9][a-z0-9_-]*$/;
const PLACES: readonly string[] = ['meeting-table', 'boss-office'];

function bossOffice(occupant: string): Desk {
  return {
    id: 'boss-office',
    label: "Boss's office",
    occupant,
    role: 'boss-office',
    enabled: true,
  };
}

/** Why a team cannot be used, or null when it can. */
export function teamIssue(team: readonly TeamMember[]): string | null {
  const ids = new Set<string>();
  for (const { id, name, role } of team) {
    if (!SAFE_ID.test(id)) {
      return `"${id}" is not a valid ID. Use lowercase letters, digits, - and _`;
    }
    if (PLACES.includes(id)) return `"${id}" is reserved for a place in the office`;
    if (ids.has(id)) return `"${id}" is used more than once`;
    if (!name.trim()) return `"${id}" has no name`;
    if (!ROLES.includes(role)) return `"${id}" has an unknown role`;
    ids.add(id);
  }
  for (const role of ['reviewer', 'boss'] as const) {
    const count = team.filter((member) => member.role === role).length;
    if (count !== 1) return `it needs exactly one ${role}, not ${count}`;
  }
  return null;
}

/** The one reviewer or boss of a team that passed teamIssue. */
export function holderOf(
  team: readonly TeamMember[],
  role: 'reviewer' | 'boss',
): TeamMember {
  return team.find((member) => member.role === role)!;
}

export function findBuilder(
  team: readonly TeamMember[],
  id: unknown,
): TeamMember | undefined {
  return team.find((member) => member.role === 'builder' && member.id === id);
}

/** Finds a decision owner by ID, or by the pilot name that older blockers use. */
export function findDecider(
  team: readonly TeamMember[],
  owner: unknown,
): TeamMember | undefined {
  const id = typeof owner === 'string' ? (PILOT_IDS.get(owner) ?? owner) : owner;
  return team.find((member) => member.id === id);
}

/** One desk per builder and reviewer, plus the two places. */
export function desksFor(team: readonly TeamMember[] | undefined): readonly Desk[] {
  if (!team) return PILOT_DESKS;
  const people = [
    ...team.filter((member) => member.role === 'builder'),
    ...team.filter((member) => member.role === 'reviewer'),
  ];
  return [
    ...people.map(
      ({ id, name, role }): Desk => ({
        id,
        label: name,
        occupant: role === 'builder' ? 'Builder' : 'Reviewer',
        role: role === 'builder' ? 'builder' : 'reviewer',
        enabled: true,
      }),
    ),
    MEETING_TABLE,
    bossOffice(team.find((member) => member.role === 'boss')?.name ?? 'Not set'),
  ];
}
