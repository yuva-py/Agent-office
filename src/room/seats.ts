import type { DeskView } from '../state/view';

/** The places drawn in the room. T-009 will scale them to the team. */
export type Seat =
  | 'first-builder'
  | 'second-builder'
  | 'reviewer'
  | 'meeting-table'
  | 'boss-office';

/** Seats people by role. A third builder has no seat, only a desk button and a table row. */
export function seatDesks(
  desks: readonly DeskView[],
): Record<Seat, DeskView | undefined> {
  const [first, second] = desks.filter((desk) => desk.role === 'builder');
  const byRole = (role: DeskView['role']) =>
    desks.find((desk) => desk.role === role);
  return {
    'first-builder': first,
    'second-builder': second,
    reviewer: byRole('reviewer'),
    'meeting-table': byRole('meeting-table'),
    'boss-office': byRole('boss-office'),
  };
}
