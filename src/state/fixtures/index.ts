import type { OfficeState } from '../types';
import builderWorking from './01-builder-working.json';
import newPushAfterApproval from './02-new-push-after-approval.json';
import blockedDecision from './03-blocked-decision.json';
import refreshFailed from './04-refresh-failed.json';

export const FIXTURES: readonly OfficeState[] = [
  builderWorking as OfficeState,
  newPushAfterApproval as OfficeState,
  blockedDecision as OfficeState,
  refreshFailed as OfficeState,
];

export function getFixtureById(id: string): OfficeState {
  return FIXTURES.find((f) => f.id === id) ?? FIXTURES[0]!;
}
