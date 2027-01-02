import { checkWarning, describeReporter, GITHUB_ACTIONS } from './checks';
import type {
  CheckRule,
  CheckRun,
  Desk,
  DeskId,
  MemberRole,
  OfficeState,
  PlaceId,
  Task,
  TeamMember,
  Verdict,
} from './types';
import {
  findPlanApproval,
  isOnHold,
  isWorkingStage,
  latestPlanVerdict,
  shaMatches,
} from './readiness';
import { findBuilder, findDecider, holderOf, PILOT_TEAM } from './team';

export type LampColor = 'green' | 'amber' | 'red' | 'grey';
export type LampLabel = 'Pass' | 'Pending' | 'Fail' | 'Unknown';
export type SpriteActivity =
  | 'idle'
  | 'typing'
  | 'walking-to-review'
  | 'blocked'
  | 'unknown';

export interface QueueItem {
  taskId: string;
  title: string;
  deskId: DeskId;
  nextAction: string;
  /** Display name of whoever acts next. */
  nextPerson: string;
  since: string;
  prNumber: number | null;
}

export interface ApprovalSummary {
  status:
    | 'approved-current'
    | 'superseded-by-push'
    /** The plan was revised or rejected, or the approval was for another revision. */
    | 'superseded-by-plan'
    | 'superseded-by-target'
    /** Nothing says which target commit was reviewed, or there is no target branch. */
    | 'target-unknown'
    | 'overridden-by-changes'
    | 'none';
  label: string;
  latestApproved: Verdict | null;
  latestCodeVerdict: Verdict | null;
}

export interface DeskView {
  deskId: DeskId;
  label: string;
  occupant: string;
  role: Desk['role'];
  enabled: boolean;
  nextAction: string;
  roomBubble: string;
  lampColor: LampColor | null;
  lampLabel: LampLabel | null;
  statusLabel: string | null;
  /** Display name of whoever acts next, `Viewer` or `None`. */
  nextPerson: string;
  /** Null when nobody on the team acts next. */
  nextRole: MemberRole | null;
  activity: SpriteActivity;
  quietClock: boolean;
  quietHours: number | null;
  stale: boolean;
  flaggedInvalid: boolean;
  validationIssue: string | null;
  task: Task | null;
  /** The task's latest commit as shown in the desk panel and the text view, null without a task. */
  lastCommitLabel: string | null;
  /** Who the task waits for and why, null without a blocker. */
  blockerLabel: string | null;
  approval: ApprovalSummary;
  queueItems: QueueItem[];
}

/** Places always exist. People come and go, so look them up with care. */
export type DesksById = Record<PlaceId, DeskView> & {
  [id: DeskId]: DeskView | undefined;
};

/** Where the work itself is, drawn as a folder. Only the replay knows this. */
export interface Handoff {
  at: DeskId;
  /** The stamp on the folder. */
  mark: 'changes' | 'approved' | 'waiting' | 'outdated' | null;
  label: string;
}

export interface OfficeView {
  fixtureId: string;
  fixtureLabel: string;
  fixtureDescription: string;
  repo: string;
  repoUrl: string;
  stale: boolean;
  lastVerifiedUtc: string;
  lastVerifiedIso: string | null;
  /** Line shown everywhere while the snapshot is unverified, null when it is verified. */
  staleNotice: string | null;
  snapshotAt: string;
  refreshError: string | null;
  queueUnavailable: boolean;
  desks: DeskView[];
  desksById: DesksById;
  /** Display name of whoever the meeting table waits for. */
  reviewerName: string;
  readyToInspect: QueueItem[];
  decisionsNeeded: QueueItem[];
  waitingForAstra: QueueItem[];
  flaggedTasks: { taskId: string; reason: string }[];
  /** What has to pass in this repository. Absent in sample data. */
  requiredChecks?: readonly CheckRule[];
  handoff?: Handoff;
}

const MS_PER_MINUTE = 60_000;
const MS_PER_HOUR = 3_600_000;
const QUIET_CLOCK_THRESHOLD_HOURS = 24;

export function shortSha(sha: string | null | undefined): string {
  if (!sha) return 'unknown';
  return sha.slice(0, 7);
}

/** Two different commits, shortened only as far as they can still be told apart. */
function shortPair(a: string, b: string): [string, string] {
  let length = 7;
  while (length < a.length && a.slice(0, length) === b.slice(0, length)) length++;
  return [a.slice(0, length), b.slice(0, length)];
}

export function formatUtcTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return '??:?? UTC';
  }
  const hh = String(date.getUTCHours()).padStart(2, '0');
  const mm = String(date.getUTCMinutes()).padStart(2, '0');
  return `${hh}:${mm} UTC`;
}

export function formatDuration(sinceIso: string, nowIso: string): string {
  const sinceMs = Date.parse(sinceIso);
  const nowMs = Date.parse(nowIso);
  if (Number.isNaN(sinceMs) || Number.isNaN(nowMs)) {
    return '0m';
  }
  const diffMs = Math.max(0, nowMs - sinceMs);
  const totalMinutes = Math.floor(diffMs / MS_PER_MINUTE);
  if (totalMinutes < 60) {
    return `${totalMinutes}m`;
  }
  const totalHours = Math.floor(diffMs / MS_PER_HOUR);
  if (totalHours < 48) {
    return `${totalHours}h`;
  }
  const days = Math.floor(totalHours / 24);
  return `${days}d`;
}

function describeLastCommit(task: Task, snapshotAt: string): string {
  const commit = task.latestCommit;
  if (!commit) {
    // A flagged record may point at the wrong branch or PR, so it cannot prove there are no commits.
    return validateTask(task) ? 'Unknown' : 'No commits yet';
  }
  const firstLine = commit.message.split(/\r?\n/)[0] ?? '';
  const age = formatDuration(commit.at, snapshotAt);
  return `${shortSha(commit.sha)} — ${firstLine} · ${commit.author} · ${age} ago`;
}

function describeBlocker(
  { blocker }: Task,
  team: readonly TeamMember[],
): string | null {
  if (!blocker) return null;
  const who =
    findDecider(team, blocker.owner)?.name ??
    (blocker.owner ? `${blocker.owner} (not on the team)` : 'Nobody named');
  return `${who}: ${blocker.question}`;
}

/** A member, or nobody on the team. Compare these as objects: names are only for display. */
type NextActor = Pick<TeamMember, 'name'> & { role: MemberRole | null };

const VIEWER: NextActor = { name: 'Viewer', role: null };
const NOBODY: NextActor = { name: 'None', role: null };

function actsNext({ name, role }: NextActor) {
  return { nextPerson: name, nextRole: role };
}

function validateTask(task: Task): string | null {
  if (task.recordIssue) {
    return task.recordIssue;
  }
  if (!task.id || !task.branch || !task.doneWhen) {
    return 'Missing required board fields (id, branch, or doneWhen)';
  }
  const finished =
    task.stage === 'merged' || task.stage === 'cancelled' || task.pr?.merged;
  if (
    !finished &&
    isOnHold(task) &&
    (!task.blocker || !task.blocker.question || !task.blocker.owner)
  ) {
    return 'Blocked task is missing decision owner or question';
  }
  if (task.stage === 'merged' && !task.pr?.merged) {
    return 'Stage is merged but GitHub shows no merged PR';
  }
  return null;
}

export function evaluateChecks(checks: CheckRun[]): {
  lampColor: LampColor;
  lampLabel: LampLabel;
  firstFailure: CheckRun | null;
  /** First check without a result that proves anything, null when none is named. */
  firstUnproven: CheckRun | null;
  hasMissingOrSkipped: boolean;
} {
  if (checks.length === 0) {
    return {
      lampColor: 'grey',
      lampLabel: 'Unknown',
      firstFailure: null,
      firstUnproven: null,
      hasMissingOrSkipped: true,
    };
  }
  const firstFailure = checks.find((c) => c.status === 'fail') ?? null;
  if (firstFailure) {
    return {
      lampColor: 'red',
      lampLabel: 'Fail',
      firstFailure,
      firstUnproven: null,
      hasMissingOrSkipped: false,
    };
  }
  if (checks.some((c) => c.status === 'pending')) {
    return {
      lampColor: 'amber',
      lampLabel: 'Pending',
      firstFailure: null,
      firstUnproven: null,
      hasMissingOrSkipped: false,
    };
  }
  // Only an explicit pass counts: missing and skipped checks prove nothing.
  const firstUnproven = checks.find((c) => c.status !== 'pass') ?? null;
  if (firstUnproven) {
    return {
      lampColor: 'grey',
      lampLabel: 'Unknown',
      firstFailure: null,
      firstUnproven,
      hasMissingOrSkipped: true,
    };
  }
  return {
    lampColor: 'green',
    lampLabel: 'Pass',
    firstFailure: null,
    firstUnproven: null,
    hasMissingOrSkipped: false,
  };
}

/** Whether only apps without trust reported this missing check. */
function usedByOthers(check: CheckRun | null, checks: CheckRun[]): boolean {
  return (
    check?.status === 'missing' &&
    checks.some(({ name, counts }) => name === check.name && counts === false)
  );
}

/** With its app where the name alone could be misunderstood. */
function nameOf(check: CheckRun, checks: CheckRun[]): string {
  const { name, appId } = check;
  const shared = checks.some((other) => other.name === name && other.appId !== appId);
  return appId !== undefined && (appId !== GITHUB_ACTIONS || shared)
    ? `${name} from ${describeReporter(check)}`
    : name;
}

/** CHANGES applies to the head it names (or to any head if it names none). */
function changesStandOn(
  verdict: Verdict | null,
  currentSha: string | null,
): boolean {
  return (
    verdict?.verdict === 'CHANGES' &&
    (!verdict.headSha || shaMatches(verdict.headSha, currentSha))
  );
}

export function deriveApproval(
  task: Task,
  reviewerName: string,
): ApprovalSummary {
  const codeVerdicts = [...task.verdicts]
    .filter(
      (v) =>
        v.kind === 'code' &&
        // A verdict on a different PR says nothing about this one.
        (!v.pr || !task.pr || v.pr === task.pr.number),
    )
    .sort((a, b) => a.sequence - b.sequence || a.at.localeCompare(b.at));

  const latestCodeVerdict =
    codeVerdicts.length > 0 ? codeVerdicts[codeVerdicts.length - 1]! : null;
  const approvedVerdicts = codeVerdicts.filter((v) => v.verdict === 'APPROVED');
  const latestApproved =
    approvedVerdicts.length > 0
      ? approvedVerdicts[approvedVerdicts.length - 1]!
      : null;

  if (!latestApproved) {
    return {
      status: 'none',
      label: latestCodeVerdict
        ? `Latest code verdict: ${latestCodeVerdict.verdict} (#${latestCodeVerdict.sequence})`
        : 'No code approval yet',
      latestApproved: null,
      latestCodeVerdict,
    };
  }

  const currentSha = task.pr?.headSha ?? task.latestCommit?.sha ?? null;
  const approvedIsCurrent = shaMatches(currentSha, latestApproved.headSha);

  // Rule: A later CHANGES beats an earlier approval, until a new push asks for a fresh review.
  if (
    latestCodeVerdict?.verdict === 'CHANGES' &&
    (approvedIsCurrent || changesStandOn(latestCodeVerdict, currentSha))
  ) {
    return {
      status: 'overridden-by-changes',
      label: `CHANGES (#${latestCodeVerdict.sequence}) overrides approval on ${shortSha(latestApproved.headSha)}`,
      latestApproved,
      latestCodeVerdict,
    };
  }

  if (!currentSha) {
    return {
      status: 'none',
      label: `Approved ${shortSha(latestApproved.headSha)}, but there is no current head to match`,
      latestApproved,
      latestCodeVerdict,
    };
  }

  // Rule: A new push cancels an old approval; old verdict stays visible as history.
  // An approval that names no head can never count as current.
  if (!approvedIsCurrent) {
    return {
      status: 'superseded-by-push',
      label: `Approved ${shortSha(latestApproved.headSha)} (superseded by ${shortSha(currentSha)})`,
      latestApproved,
      latestCodeVerdict,
    };
  }

  // A merged or closed PR keeps the approval it had. What moved since does not matter
  const outdated =
    task.pr?.merged || task.pr?.state === 'closed'
      ? null
      : outdatedBy(task, latestApproved);
  if (outdated) {
    return {
      status: outdated.status,
      label: `Approved ${shortSha(latestApproved.headSha)}, but ${outdated.reason}`,
      latestApproved,
      latestCodeVerdict,
    };
  }

  const target =
    task.pr && latestApproved.baseSha
      ? ` for ${task.pr.baseBranch} at ${shortSha(latestApproved.baseSha)}`
      : '';
  return {
    status: 'approved-current',
    label: `Approved on ${shortSha(latestApproved.headSha)}${target} by ${reviewerName}`,
    latestApproved,
    latestCodeVerdict,
  };
}

/** Why an approval of the current head no longer covers the plan or the target, or null. */
function outdatedBy(
  task: Task,
  approved: Verdict,
): { status: ApprovalSummary['status']; reason: string } | null {
  const plan = findPlanApproval(task);
  if ('issue' in plan) {
    return { status: 'superseded-by-plan', reason: plan.issue.replace(/^The/, 'the') };
  }
  if (approved.planRevision !== plan.revision) {
    return {
      status: 'superseded-by-plan',
      reason: approved.planRevision
        ? `that covered plan ${approved.planRevision}, and the plan is now ${plan.revision}`
        : 'the plan it covered is not recorded',
    };
  }
  if (!task.pr) return null;
  const { baseBranch, targetSha } = task.pr;
  if (!targetSha) {
    return { status: 'target-unknown', reason: `the target branch ${baseBranch} was not found` };
  }
  if (!approved.baseSha) {
    return {
      status: 'target-unknown',
      reason: `the commit of ${baseBranch} it covered is not recorded`,
    };
  }
  if (!shaMatches(approved.baseSha, targetSha)) {
    const [reviewed, current] = shortPair(approved.baseSha, targetSha);
    return {
      status: 'superseded-by-target',
      reason: `that covered ${reviewed} as the target, and ${baseBranch} is now at ${current}`,
    };
  }
  return null;
}

interface EvaluatedTask {
  task: Task;
  /** Action line for the actor who must move this task forward. */
  actorAction: string;
  /** Short bubble for the actor who must move this task forward. */
  actorBubble: string;
  /** Line shown on the task owner's desk (action line if owner acts, waiting-for line otherwise). */
  ownerDeskAction: string;
  /** Short bubble shown above the task owner's desk. */
  ownerDeskBubble: string;
  lampColor: LampColor;
  lampLabel: LampLabel;
  next: NextActor;
  ownerActivity: SpriteActivity;
  quietClock: boolean;
  quietHours: number | null;
  approval: ApprovalSummary;
  flaggedInvalid: boolean;
  validationIssue: string | null;
  readyToInspect: QueueItem | null;
  decisionNeeded: QueueItem | null;
  waitingForAstra: QueueItem | null;
}

function evaluateTask(
  task: Task,
  snapshotAt: string,
  team: readonly TeamMember[],
): EvaluatedTask {
  const reviewer = holderOf(team, 'reviewer');
  const boss = holderOf(team, 'boss');
  const owner = findBuilder(team, task.owner);
  // A hold that names nobody on the team still needs somebody to end it
  const knownDecider = findDecider(team, task.blocker?.owner);
  const decider = knownDecider ?? boss;
  const approval = deriveApproval(task, reviewer.name);
  const validationIssue = validateTask(task);
  const currentSha = task.pr?.headSha ?? task.latestCommit?.sha ?? null;

  let quietClock = false;
  let quietHours: number | null = null;
  if (
    task.latestCommit &&
    task.stage !== 'merged' &&
    task.stage !== 'cancelled'
  ) {
    const commitMs = Date.parse(task.latestCommit.at);
    const nowMs = Date.parse(snapshotAt);
    if (!Number.isNaN(commitMs) && !Number.isNaN(nowMs)) {
      const hours = (nowMs - commitMs) / MS_PER_HOUR;
      if (hours >= QUIET_CLOCK_THRESHOLD_HOURS) {
        quietClock = true;
        quietHours = Math.floor(hours);
      }
    }
  }

  if (validationIssue || !owner) {
    const issue = validationIssue ?? `${task.owner} is not a builder on the team`;
    const action = `Invalid board record (${task.id}): ${issue}.`;
    return {
      task,
      actorAction: action,
      actorBubble: `Invalid ${task.id}`,
      ownerDeskAction: action,
      ownerDeskBubble: `Invalid ${task.id}`,
      lampColor: 'grey',
      lampLabel: 'Unknown',
      next: boss,
      ownerActivity: 'blocked',
      quietClock,
      quietHours,
      approval,
      flaggedInvalid: true,
      validationIssue: issue,
      readyToInspect: null,
      decisionNeeded: null,
      waitingForAstra: null,
    };
  }

  const checkEval = evaluateChecks(task.checks.filter(({ counts }) => counts !== false));
  const { lampColor, lampLabel, firstFailure, firstUnproven, hasMissingOrSkipped } =
    checkEval;

  // 1. Merged — GitHub decides this, even if the board has not caught up
  if (task.stage === 'merged' || task.pr?.merged) {
    if (!task.lessonRecorded) {
      const actorAction = task.pr
        ? `PR #${task.pr.number} merged. Record the lesson.`
        : `${task.id} merged. Record the lesson.`;
      const ownerDeskAction = task.pr
        ? `Waiting for ${boss.name} to record the lesson for PR #${task.pr.number}.`
        : `Waiting for ${boss.name} to record the lesson for ${task.id}.`;
      const actorBubble = task.pr
        ? `Lesson for PR #${task.pr.number}`
        : `Lesson for ${task.id}`;
      const since = task.pr?.mergedAt ?? task.startedAt;
      return {
        task,
        actorAction,
        actorBubble,
        ownerDeskAction,
        ownerDeskBubble: `Waiting on ${boss.name}`,
        lampColor,
        lampLabel,
        next: boss,
        ownerActivity: 'idle',
        quietClock: false,
        quietHours: null,
        approval,
        flaggedInvalid: false,
        validationIssue: null,
        readyToInspect: null,
        decisionNeeded: {
          taskId: task.id,
          title: task.title,
          deskId: task.owner,
          nextAction: actorAction,
          nextPerson: boss.name,
          since,
          prNumber: task.pr?.number ?? null,
        },
        waitingForAstra: null,
      };
    }
    const closedAction = task.pr
      ? `PR #${task.pr.number} merged and closed.`
      : `${task.id} closed.`;
    return {
      task,
      actorAction: closedAction,
      actorBubble: `${task.id} closed`,
      ownerDeskAction: closedAction,
      ownerDeskBubble: `${task.id} closed`,
      lampColor,
      lampLabel,
      next: NOBODY,
      ownerActivity: 'idle',
      quietClock: false,
      quietHours: null,
      approval,
      flaggedInvalid: false,
      validationIssue: null,
      readyToInspect: null,
      decisionNeeded: null,
      waitingForAstra: null,
    };
  }

  // 2. Cancelled
  if (task.stage === 'cancelled') {
    const action = `${task.id} cancelled.`;
    return {
      task,
      actorAction: action,
      actorBubble: `${task.id} cancelled`,
      ownerDeskAction: action,
      ownerDeskBubble: `${task.id} cancelled`,
      lampColor: 'grey',
      lampLabel: 'Unknown',
      next: NOBODY,
      ownerActivity: 'idle',
      quietClock: false,
      quietHours: null,
      approval,
      flaggedInvalid: false,
      validationIssue: null,
      readyToInspect: null,
      decisionNeeded: null,
      waitingForAstra: null,
    };
  }

  // 3. On hold for a decision, whatever the stage says
  if (task.blocker) {
    const wait = formatDuration(task.blocker.since, snapshotAt);
    const unresolved = knownDecider
      ? ''
      : ` ${task.blocker.owner} should decide, but is not on the team.`;
    const actorAction = `${task.blocker.question}${unresolved} Waiting ${wait}.`;
    const ownerActs = decider.id === owner.id;
    const ownerDeskAction = ownerActs
      ? actorAction
      : `Waiting for ${decider.name}'s decision (${wait}).`;
    const ownerDeskBubble = ownerActs
      ? `Decide ${task.id}`
      : `Waiting on ${decider.name}`;
    const item: QueueItem = {
      taskId: task.id,
      title: task.title,
      deskId: task.owner,
      nextAction: actorAction,
      nextPerson: decider.name,
      since: task.blocker.since,
      prNumber: task.pr?.number ?? null,
    };
    return {
      task,
      actorAction,
      actorBubble: `Decision: ${task.id}`,
      ownerDeskAction,
      ownerDeskBubble,
      lampColor,
      lampLabel,
      next: decider,
      ownerActivity: 'blocked',
      quietClock,
      quietHours,
      approval,
      flaggedInvalid: false,
      validationIssue: null,
      readyToInspect: null,
      decisionNeeded: decider.id === boss.id ? item : null,
      waitingForAstra: decider.id === reviewer.id ? item : null,
    };
  }

  // 3b. PR closed without merging — nothing to review or inspect
  if (task.pr?.state === 'closed') {
    const action = `PR #${task.pr.number} was closed without merging. Reopen it or open a new PR.`;
    return {
      task,
      actorAction: action,
      actorBubble: `Reopen #${task.pr.number}`,
      ownerDeskAction: action,
      ownerDeskBubble: `Reopen #${task.pr.number}`,
      lampColor,
      lampLabel,
      next: owner,
      ownerActivity: 'idle',
      quietClock,
      quietHours,
      approval,
      flaggedInvalid: false,
      validationIssue: null,
      readyToInspect: null,
      decisionNeeded: null,
      waitingForAstra: null,
    };
  }

  // 4. Test failure — builder must act (acceptance tests are meant to fail before code exists)
  if (firstFailure && task.stage !== 'tests' && task.stage !== 'plan') {
    const shaSuffix = currentSha ? ` on ${shortSha(currentSha)}` : '';
    const action = `${nameOf(firstFailure, task.checks)} failed${shaSuffix}. Open test log.`;
    return {
      task,
      actorAction: action,
      actorBubble: `Fix ${firstFailure.name}`,
      ownerDeskAction: action,
      ownerDeskBubble: `Fix ${firstFailure.name}`,
      lampColor,
      lampLabel,
      next: owner,
      ownerActivity: 'typing',
      quietClock,
      quietHours,
      approval,
      flaggedInvalid: false,
      validationIssue: null,
      readyToInspect: null,
      decisionNeeded: null,
      waitingForAstra: null,
    };
  }

  // 5. Later CHANGES verdict overrides earlier approval, or task in changes stage — builder must act
  if (
    approval.status === 'overridden-by-changes' ||
    changesStandOn(approval.latestCodeVerdict, currentSha) ||
    task.stage === 'changes'
  ) {
    const reviewedSha =
      approval.latestCodeVerdict?.verdict === 'CHANGES'
        ? approval.latestCodeVerdict.headSha ?? currentSha
        : currentSha;
    const shaSuffix = reviewedSha ? ` on ${shortSha(reviewedSha)}` : '';
    // The board alone does not say who asked, it may have been a former reviewer
    const request =
      approval.latestCodeVerdict?.verdict === 'CHANGES'
        ? `${reviewer.name} requested changes`
        : 'Changes were requested';
    const action = `${request}${shaSuffix}. Update ${task.id}.`;
    return {
      task,
      actorAction: action,
      actorBubble: `Update ${task.id}`,
      ownerDeskAction: action,
      ownerDeskBubble: `Update ${task.id}`,
      lampColor,
      lampLabel,
      next: owner,
      ownerActivity: 'typing',
      quietClock,
      quietHours,
      approval,
      flaggedInvalid: false,
      validationIssue: null,
      readyToInspect: null,
      decisionNeeded: null,
      waitingForAstra: null,
    };
  }

  // 6. New push after approval -> the reviewer owns next review; builder's desk gets a "waiting for" line
  if (approval.status === 'superseded-by-push') {
    const reviewedSha = shortSha(approval.latestCodeVerdict?.headSha);
    const newSha = shortSha(currentSha);
    const actorAction = `${reviewer.name} reviewed ${reviewedSha}. Review ${newSha}.`;
    const ownerDeskAction = `Waiting for ${reviewer.name}'s review of ${newSha}.`;
    const since =
      task.reviewRequestedAt ?? task.latestCommit?.at ?? task.startedAt;
    return {
      task,
      actorAction,
      actorBubble: `Review ${newSha}`,
      ownerDeskAction,
      ownerDeskBubble: `Waiting on ${reviewer.name}`,
      lampColor,
      lampLabel,
      next: reviewer,
      ownerActivity: 'idle',
      quietClock,
      quietHours,
      approval,
      flaggedInvalid: false,
      validationIssue: null,
      readyToInspect: null,
      decisionNeeded: null,
      waitingForAstra: {
        taskId: task.id,
        title: task.title,
        deskId: task.owner,
        nextAction: actorAction,
        nextPerson: reviewer.name,
        since,
        prNumber: task.pr?.number ?? null,
      },
    };
  }

  const unchanged = {
    task,
    lampColor,
    lampLabel,
    quietClock,
    quietHours,
    approval,
    flaggedInvalid: false,
    validationIssue: null,
    readyToInspect: null,
    decisionNeeded: null,
    waitingForAstra: null,
  };
  const ownerMust = (action: string, bubble: string): EvaluatedTask => ({
    ...unchanged,
    actorAction: action,
    actorBubble: bubble,
    ownerDeskAction: action,
    ownerDeskBubble: bubble,
    next: owner,
    ownerActivity: 'typing',
  });
  /** For the reviewer or the boss. The owner's desk says what it waits for. */
  const otherMust = (
    who: TeamMember,
    action: string,
    bubble: string,
    awaited: string,
  ): EvaluatedTask => {
    const item: QueueItem = {
      taskId: task.id,
      title: task.title,
      deskId: task.owner,
      nextAction: action,
      nextPerson: who.name,
      since: task.reviewRequestedAt ?? task.latestCommit?.at ?? task.startedAt,
      prNumber: task.pr?.number ?? null,
    };
    return {
      ...unchanged,
      actorAction: action,
      actorBubble: bubble,
      ownerDeskAction: `Waiting for ${who.name} to ${awaited}.`,
      ownerDeskBubble: `Waiting on ${who.name}`,
      next: who,
      ownerActivity: 'idle',
      decisionNeeded: who === boss ? item : null,
      waitingForAstra: who === reviewer ? item : null,
    };
  };

  // 6b. The approval does not cover the plan that counts now
  if (approval.status === 'superseded-by-plan') {
    const head = shortSha(currentSha);
    const plan = findPlanApproval(task);
    if ('issue' in plan) {
      const latest = latestPlanVerdict(task.verdicts);
      const judged = task.verdicts.some(
        (v) => v.kind === 'plan' && v.planRevision === task.planRevision,
      );
      if (latest?.verdict === 'PLAN_CHANGES' && judged) {
        return ownerMust(
          `Revise plan for ${task.id} after ${reviewer.name} feedback.`,
          `Revise ${task.id} plan`,
        );
      }
      if (!task.planRevision || (latest?.verdict === 'PLAN_OK' && judged)) {
        // Nobody can review what the board does not name
        return otherMust(
          boss,
          `${plan.issue}. Correct the board for ${task.id}.`,
          `Board: ${task.id}`,
          `correct the plan revision of ${task.id} on the board`,
        );
      }
      return otherMust(
        reviewer,
        `Review plan (${task.planRevision}) for ${task.id}.`,
        `Plan ${task.id}`,
        `review plan ${task.planRevision} for ${task.id}`,
      );
    }
    // In any other stage the work on the new plan is still going on
    if (task.stage === 'review') {
      const before = approval.latestApproved?.planRevision;
      return otherMust(
        reviewer,
        `${reviewer.name} approved ${head} for ${before ? `plan ${before}` : 'a plan that is not recorded'}. Review it for plan ${plan.revision}.`,
        `Review ${head}`,
        `review ${head} for plan ${plan.revision}`,
      );
    }
  }

  const approvesHead =
    approval.status === 'approved-current' ||
    approval.status === 'superseded-by-target' ||
    approval.status === 'target-unknown';

  // 6c. Approved, but the board says that nobody has started
  if (approvesHead && task.stage === 'todo') {
    return otherMust(
      boss,
      `${task.id} has an approved commit, but the board still says todo. Correct its stage.`,
      `Board: ${task.id}`,
      `correct the stage of ${task.id} on the board`,
    );
  }

  // 6d. The approval does not cover the target branch as it is now
  if (task.pr && isWorkingStage(task.stage)) {
    const head = shortSha(currentSha);
    const { number, baseBranch, targetSha } = task.pr;
    if (approval.status === 'superseded-by-target') {
      const [reviewed, current] = shortPair(
        approval.latestApproved?.baseSha ?? '',
        targetSha ?? '',
      );
      return ownerMust(
        `${head} was reviewed on ${reviewed}, but ${baseBranch} is now at ${current}. Merge ${baseBranch} into ${task.branch} and push for a new review.`,
        `Take in ${baseBranch}`,
      );
    }
    if (approval.status === 'target-unknown') {
      return targetSha
        ? otherMust(
            reviewer,
            `The approval of ${head} names no target commit, so its base is unknown. Review ${head} on ${baseBranch} at ${shortSha(targetSha)}.`,
            `Review ${head}`,
            `review ${head} on the current ${baseBranch}`,
          )
        : otherMust(
            reviewer,
            `The target branch ${baseBranch} of PR #${number} was not found. Check where it should go.`,
            `Check #${number}`,
            `check the target of PR #${number}`,
          );
    }
  }

  // 7. Approved on exact current head -> check PR + checks readiness
  if (approval.status === 'approved-current' && isWorkingStage(task.stage)) {
    if (!task.pr) {
      const action = `No open PR for ${task.id}. Open PR to main.`;
      return {
        task,
        actorAction: action,
        actorBubble: `Open PR ${task.id}`,
        ownerDeskAction: action,
        ownerDeskBubble: `Open PR ${task.id}`,
        lampColor,
        lampLabel,
        next: owner,
        ownerActivity: 'typing',
        quietClock,
        quietHours,
        approval,
        flaggedInvalid: false,
        validationIssue: null,
        readyToInspect: null,
        decisionNeeded: null,
        waitingForAstra: null,
      };
    }
    if (lampColor === 'amber') {
      const action = `PR #${task.pr.number} checks pending on ${shortSha(currentSha)}. Wait for pass.`;
      return {
        task,
        actorAction: action,
        actorBubble: 'Checks pending',
        ownerDeskAction: `Waiting for checks on ${shortSha(currentSha)}.`,
        ownerDeskBubble: 'Checks pending',
        lampColor,
        lampLabel,
        next: VIEWER,
        ownerActivity: 'idle',
        quietClock,
        quietHours,
        approval,
        flaggedInvalid: false,
        validationIssue: null,
        readyToInspect: null,
        decisionNeeded: null,
        waitingForAstra: null,
      };
    }
    if (hasMissingOrSkipped) {
      const proof = firstUnproven
        ? `${nameOf(firstUnproven, task.checks)} is ${firstUnproven.status}`
        : 'No check results';
      const reason = usedByOthers(firstUnproven, task.checks) ? ` ${firstUnproven?.detail}` : '';
      const action = `${proof} on ${shortSha(currentSha)}. Run required checks for PR #${task.pr.number}.${reason}`;
      return {
        task,
        actorAction: action,
        actorBubble: 'Run checks',
        ownerDeskAction: action,
        ownerDeskBubble: 'Run checks',
        lampColor,
        lampLabel,
        next: owner,
        ownerActivity: 'typing',
        quietClock,
        quietHours,
        approval,
        flaggedInvalid: false,
        validationIssue: null,
        readyToInspect: null,
        decisionNeeded: null,
        waitingForAstra: null,
      };
    }
    if (task.pr.draft) {
      const action = `PR #${task.pr.number} is a draft. Mark ready for inspection.`;
      return {
        task,
        actorAction: action,
        actorBubble: `Un-draft #${task.pr.number}`,
        ownerDeskAction: action,
        ownerDeskBubble: `Un-draft #${task.pr.number}`,
        lampColor,
        lampLabel,
        next: owner,
        ownerActivity: 'typing',
        quietClock,
        quietHours,
        approval,
        flaggedInvalid: false,
        validationIssue: null,
        readyToInspect: null,
        decisionNeeded: null,
        waitingForAstra: null,
      };
    }
    if (task.pr.baseBranch !== 'main') {
      const action = `PR #${task.pr.number} targets ${task.pr.baseBranch}, not main. Retarget PR.`;
      return {
        task,
        actorAction: action,
        actorBubble: `Retarget #${task.pr.number}`,
        ownerDeskAction: action,
        ownerDeskBubble: `Retarget #${task.pr.number}`,
        lampColor,
        lampLabel,
        next: owner,
        ownerActivity: 'typing',
        quietClock,
        quietHours,
        approval,
        flaggedInvalid: false,
        validationIssue: null,
        readyToInspect: null,
        decisionNeeded: null,
        waitingForAstra: null,
      };
    }
    if (task.pr.mergeable === false) {
      const action = `PR #${task.pr.number} has merge conflicts. Rebase on main.`;
      return {
        task,
        actorAction: action,
        actorBubble: `Rebase #${task.pr.number}`,
        ownerDeskAction: action,
        ownerDeskBubble: `Rebase #${task.pr.number}`,
        lampColor,
        lampLabel,
        next: owner,
        ownerActivity: 'typing',
        quietClock,
        quietHours,
        approval,
        flaggedInvalid: false,
        validationIssue: null,
        readyToInspect: null,
        decisionNeeded: null,
        waitingForAstra: null,
      };
    }
    if (task.pr.mergeable !== true) {
      const action = `PR #${task.pr.number} mergeability unknown. Refresh to verify.`;
      return {
        task,
        actorAction: action,
        actorBubble: 'Check mergeability',
        ownerDeskAction: `Waiting for mergeability check on PR #${task.pr.number}.`,
        ownerDeskBubble: 'Waiting on check',
        lampColor: 'amber',
        lampLabel: 'Pending',
        next: VIEWER,
        ownerActivity: 'idle',
        quietClock,
        quietHours,
        approval,
        flaggedInvalid: false,
        validationIssue: null,
        readyToInspect: null,
        decisionNeeded: null,
        waitingForAstra: null,
      };
    }

    // Everything matches -> the boss must inspect; builder desk shows waiting-for line
    const warning = checkWarning(task.checks);
    const actorAction = `PR #${task.pr.number} passes its required checks on ${shortSha(currentSha)}. Inspect on GitHub.${warning ? ` ${warning}` : ''}`;
    const ownerDeskAction = `Waiting for ${boss.name} to inspect PR #${task.pr.number}.`;
    const since = approval.latestApproved?.at ?? task.startedAt;
    return {
      task,
      actorAction,
      actorBubble: `Inspect PR #${task.pr.number}`,
      ownerDeskAction,
      ownerDeskBubble: `Waiting on ${boss.name}`,
      lampColor,
      lampLabel,
      next: boss,
      ownerActivity: 'idle',
      quietClock,
      quietHours,
      approval,
      flaggedInvalid: false,
      validationIssue: null,
      readyToInspect: {
        taskId: task.id,
        title: task.title,
        deskId: task.owner,
        nextAction: actorAction,
        nextPerson: boss.name,
        since,
        prNumber: task.pr.number,
      },
      decisionNeeded: null,
      waitingForAstra: null,
    };
  }

  // 8. Stage: review (waiting for the initial code review)
  if (task.stage === 'review') {
    const sha = shortSha(currentSha);
    const actorAction = task.pr
      ? `Review PR #${task.pr.number} on ${sha}.`
      : `Review ${task.id}.`;
    const ownerDeskAction = `Waiting for ${reviewer.name}'s review of ${sha}.`;
    const since =
      task.reviewRequestedAt ?? task.latestCommit?.at ?? task.startedAt;
    return {
      task,
      actorAction,
      actorBubble: `Review ${sha}`,
      ownerDeskAction,
      ownerDeskBubble: `Waiting on ${reviewer.name}`,
      lampColor,
      lampLabel,
      next: reviewer,
      ownerActivity: 'idle',
      quietClock,
      quietHours,
      approval,
      flaggedInvalid: false,
      validationIssue: null,
      readyToInspect: null,
      decisionNeeded: null,
      waitingForAstra: {
        taskId: task.id,
        title: task.title,
        deskId: task.owner,
        nextAction: actorAction,
        nextPerson: reviewer.name,
        since,
        prNumber: task.pr?.number ?? null,
      },
    };
  }

  // 9. Stage: tests (the reviewer writes failing acceptance tests first)
  if (task.stage === 'tests') {
    const actorAction = `Write failing acceptance tests for ${task.id}.`;
    return {
      task,
      actorAction,
      actorBubble: `Tests for ${task.id}`,
      ownerDeskAction: `Waiting for ${reviewer.name}'s acceptance tests for ${task.id}.`,
      ownerDeskBubble: `Waiting on ${reviewer.name}`,
      lampColor,
      lampLabel,
      next: reviewer,
      ownerActivity: 'idle',
      quietClock,
      quietHours,
      approval,
      flaggedInvalid: false,
      validationIssue: null,
      readyToInspect: null,
      decisionNeeded: null,
      waitingForAstra: {
        taskId: task.id,
        title: task.title,
        deskId: task.owner,
        nextAction: actorAction,
        nextPerson: reviewer.name,
        since: task.reviewRequestedAt ?? task.startedAt,
        prNumber: task.pr?.number ?? null,
      },
    };
  }

  // 10. Stage: plan
  if (task.stage === 'plan') {
    const planVerdicts = task.verdicts
      .filter((v) => v.kind === 'plan')
      .sort((a, b) => a.sequence - b.sequence);
    const latestPlan =
      planVerdicts.length > 0 ? planVerdicts[planVerdicts.length - 1]! : null;
    if (
      !latestPlan ||
      (task.planRevision && latestPlan.planRevision !== task.planRevision)
    ) {
      const rev = task.planRevision ? ` (${task.planRevision})` : '';
      const actorAction = `Review plan${rev} for ${task.id}.`;
      return {
        task,
        actorAction,
        actorBubble: `Plan ${task.id}`,
        ownerDeskAction: `Waiting for ${reviewer.name}'s plan verdict for ${task.id}.`,
        ownerDeskBubble: `Waiting on ${reviewer.name}`,
        lampColor,
        lampLabel,
        next: reviewer,
        ownerActivity: 'idle',
        quietClock,
        quietHours,
        approval,
        flaggedInvalid: false,
        validationIssue: null,
        readyToInspect: null,
        decisionNeeded: null,
        waitingForAstra: {
          taskId: task.id,
          title: task.title,
          deskId: task.owner,
          nextAction: actorAction,
          nextPerson: reviewer.name,
          since: task.reviewRequestedAt ?? task.startedAt,
          prNumber: task.pr?.number ?? null,
        },
      };
    }
    if (latestPlan.verdict === 'PLAN_CHANGES') {
      const action = `Revise plan for ${task.id} after ${reviewer.name} feedback.`;
      return {
        task,
        actorAction: action,
        actorBubble: `Revise ${task.id} plan`,
        ownerDeskAction: action,
        ownerDeskBubble: `Revise ${task.id} plan`,
        lampColor,
        lampLabel,
        next: owner,
        ownerActivity: 'typing',
        quietClock,
        quietHours,
        approval,
        flaggedInvalid: false,
        validationIssue: null,
        readyToInspect: null,
        decisionNeeded: null,
        waitingForAstra: null,
      };
    }
  }

  // 11. Stage: building or todo
  if (!task.latestCommit) {
    const action = `No commits yet on ${task.branch}. Start ${task.id}.`;
    return {
      task,
      actorAction: action,
      actorBubble: `Start ${task.id}`,
      ownerDeskAction: action,
      ownerDeskBubble: `Start ${task.id}`,
      lampColor,
      lampLabel,
      next: owner,
      ownerActivity: 'idle',
      quietClock,
      quietHours,
      approval,
      flaggedInvalid: false,
      validationIssue: null,
      readyToInspect: null,
      decisionNeeded: null,
      waitingForAstra: null,
    };
  }

  const nextAction =
    lampColor === 'amber'
      ? `Checks running on ${shortSha(currentSha)} for ${task.id}.`
      : `Working on ${task.id} (${shortSha(currentSha)}). Prepare PR for review.`;

  return {
    task,
    actorAction: nextAction,
    actorBubble: `Building ${task.id}`,
    ownerDeskAction: nextAction,
    ownerDeskBubble: `Building ${task.id}`,
    lampColor,
    lampLabel,
    next: owner,
    ownerActivity: 'typing',
    quietClock,
    quietHours,
    approval,
    flaggedInvalid: false,
    validationIssue: null,
    readyToInspect: null,
    decisionNeeded: null,
    waitingForAstra: null,
  };
}

function sortOldestFirst(items: QueueItem[]): QueueItem[] {
  return [...items].sort((a, b) => a.since.localeCompare(b.since));
}

const EMPTY_APPROVAL: ApprovalSummary = {
  status: 'none',
  label: 'No active task',
  latestApproved: null,
  latestCodeVerdict: null,
};

/**
 * Pure state derivation function: OfficeState -> OfficeView.
 * Feeds both the 2D Phaser room and the accessible HTML text view.
 */
export function deriveOfficeView(state: OfficeState): OfficeView {
  const { lastVerifiedAt } = state.refresh;
  const lastVerifiedUtc = lastVerifiedAt
    ? formatUtcTime(lastVerifiedAt)
    : 'never';
  const stale = state.refresh.status === 'failed';
  const team = state.team ?? PILOT_TEAM;

  if (stale) {
    const staleLine = lastVerifiedAt
      ? `Last verified at ${lastVerifiedUtc}. Current state unknown.`
      : 'Not verified yet. Current state unknown.';
    const staleBubble = lastVerifiedAt
      ? `Unknown (${lastVerifiedUtc})`
      : 'Unknown';
    const desks: DeskView[] = state.desks.map((desk) => {
      const isBoss = desk.id === 'boss-office';
      return {
        deskId: desk.id,
        label: desk.label,
        occupant: desk.occupant,
        role: desk.role,
        enabled: desk.enabled,
        nextAction: staleLine,
        roomBubble: staleBubble,
        // Boss's office never shows a test lamp
        lampColor: isBoss ? null : 'grey',
        lampLabel: isBoss ? null : 'Unknown',
        statusLabel: null,
        ...actsNext(VIEWER),
        activity: 'unknown',
        quietClock: false,
        quietHours: null,
        stale: true,
        flaggedInvalid: false,
        validationIssue: null,
        task: null,
        lastCommitLabel: 'Unknown',
        blockerLabel: null,
        approval: {
          status: 'none',
          label: 'Unverified — refresh failed',
          latestApproved: null,
          latestCodeVerdict: null,
        },
        queueItems: [],
      };
    });

    const desksById = Object.fromEntries(
      desks.map((d) => [d.deskId, d]),
    ) as DesksById;

    return {
      fixtureId: state.id,
      fixtureLabel: state.label,
      fixtureDescription: state.description,
      repo: state.repo,
      repoUrl: state.repoUrl,
      requiredChecks: state.requiredChecks,
      stale: true,
      lastVerifiedUtc,
      lastVerifiedIso: lastVerifiedAt,
      staleNotice: staleLine,
      snapshotAt: state.refresh.snapshotAt,
      refreshError: state.refresh.error ?? 'Refresh failed.',
      queueUnavailable: true,
      desks,
      desksById,
    // A team that could not be used has no reviewer
    reviewerName:
      team.find(({ role }) => role === 'reviewer')?.name ?? 'the reviewer',
      readyToInspect: [],
      decisionsNeeded: [],
      waitingForAstra: [],
      flaggedTasks: [],
    };
  }

  const evaluated = state.tasks.map((task) =>
    evaluateTask(task, state.refresh.snapshotAt, team),
  );
  const reviewer = holderOf(team, 'reviewer');
  const boss = holderOf(team, 'boss');

  const flaggedTasks = evaluated
    .filter((e) => e.flaggedInvalid && e.validationIssue)
    .map((e) => ({ taskId: e.task.id, reason: e.validationIssue! }));

  const readyToInspect = sortOldestFirst(
    evaluated
      .map((e) => e.readyToInspect)
      .filter((item): item is QueueItem => item !== null),
  );

  const decisionsNeeded = sortOldestFirst(
    evaluated
      .map((e) => e.decisionNeeded)
      .filter((item): item is QueueItem => item !== null),
  );

  const waitingForAstra = sortOldestFirst(
    evaluated
      .map((e) => e.waitingForAstra)
      .filter((item): item is QueueItem => item !== null),
  );

  // Each builder desk shows active work first, then a pending lesson, then closed tasks.
  const deskRank = (ev: EvaluatedTask): number => {
    if (ev.next === NOBODY) return 2;
    return ev.task.stage === 'merged' || ev.task.pr?.merged ? 1 : 0;
  };
  const taskByOwner = new Map<string, EvaluatedTask>();
  for (const ev of evaluated) {
    const shown = taskByOwner.get(ev.task.owner);
    if (!shown || deskRank(ev) < deskRank(shown)) {
      taskByOwner.set(ev.task.owner, ev);
    }
  }

  const firstReview =
    waitingForAstra.length > 0
      ? evaluated.find((e) => e.task.id === waitingForAstra[0]!.taskId) ?? null
      : null;

  const deskViews = state.desks.map((desk): Omit<DeskView, 'lastCommitLabel' | 'blockerLabel'> => {
    if (desk.role === 'builder') {
      const ev = taskByOwner.get(desk.id);
      if (!ev) {
        const availability = desk.enabled ? 'Available' : 'Not enabled';
        return {
          deskId: desk.id,
          label: desk.label,
          occupant: desk.occupant,
          role: desk.role,
          enabled: desk.enabled,
          nextAction: desk.enabled
            ? 'Available — no task assigned.'
            : 'Not enabled.',
          roomBubble: availability,
          lampColor: null,
          lampLabel: null,
          statusLabel: availability,
          ...actsNext(NOBODY),
          activity: 'idle',
          quietClock: false,
          quietHours: null,
          stale: false,
          flaggedInvalid: false,
          validationIssue: null,
          task: null,
          approval: EMPTY_APPROVAL,
          queueItems: [],
        };
      }
      return {
        deskId: desk.id,
        label: desk.label,
        occupant: desk.occupant,
        role: desk.role,
        enabled: desk.enabled,
        nextAction: ev.ownerDeskAction,
        roomBubble: ev.ownerDeskBubble,
        lampColor: ev.lampColor,
        lampLabel: ev.lampLabel,
        statusLabel: null,
        ...actsNext(ev.next),
        activity: ev.ownerActivity,
        quietClock: ev.quietClock,
        quietHours: ev.quietHours,
        stale: false,
        flaggedInvalid: ev.flaggedInvalid,
        validationIssue: ev.validationIssue,
        task: ev.task,
        approval: ev.approval,
        queueItems: [],
      };
    }

    if (desk.role === 'reviewer') {
      if (firstReview) {
        return {
          deskId: desk.id,
          label: desk.label,
          occupant: desk.occupant,
          role: desk.role,
          enabled: desk.enabled,
          nextAction: firstReview.actorAction,
          roomBubble: firstReview.actorBubble,
          lampColor: firstReview.lampColor,
          lampLabel: firstReview.lampLabel,
          statusLabel: null,
          ...actsNext(reviewer),
          activity: 'walking-to-review',
          quietClock: firstReview.quietClock,
          quietHours: firstReview.quietHours,
          stale: false,
          flaggedInvalid: false,
          validationIssue: null,
          task: firstReview.task,
          approval: firstReview.approval,
          queueItems: waitingForAstra,
        };
      }
      const availability = desk.enabled ? 'Available' : 'Not enabled';
      return {
        deskId: desk.id,
        label: desk.label,
        occupant: desk.occupant,
        role: desk.role,
        enabled: desk.enabled,
        nextAction: desk.enabled
          ? 'Available — no reviews waiting.'
          : 'Not enabled.',
        roomBubble: availability,
        lampColor: null,
        lampLabel: null,
        statusLabel: availability,
        ...actsNext(NOBODY),
        activity: 'idle',
        quietClock: false,
        quietHours: null,
        stale: false,
        flaggedInvalid: false,
        validationIssue: null,
        task: null,
        approval: EMPTY_APPROVAL,
        queueItems: [],
      };
    }

    if (desk.id === 'meeting-table') {
      if (waitingForAstra.length === 0) {
        return {
          deskId: desk.id,
          label: desk.label,
          occupant: desk.occupant,
          role: desk.role,
          enabled: desk.enabled,
          nextAction: `No tasks waiting for ${reviewer.name}.`,
          roomBubble: 'Available',
          lampColor: null,
          lampLabel: null,
          statusLabel: 'Available',
          ...actsNext(NOBODY),
          activity: 'idle',
          quietClock: false,
          quietHours: null,
          stale: false,
          flaggedInvalid: false,
          validationIssue: null,
          task: null,
          approval: EMPTY_APPROVAL,
          queueItems: [],
        };
      }
      const nextAction =
        waitingForAstra.length === 1
          ? waitingForAstra[0]!.nextAction
          : `${waitingForAstra.length} tasks waiting for ${reviewer.name}. Next: ${waitingForAstra[0]!.taskId}.`;
      const roomBubble =
        waitingForAstra.length === 1
          ? firstReview?.actorBubble ?? `Review ${waitingForAstra[0]!.taskId}`
          : `${waitingForAstra.length} reviews waiting`;
      return {
        deskId: desk.id,
        label: desk.label,
        occupant: desk.occupant,
        role: desk.role,
        enabled: desk.enabled,
        nextAction,
        roomBubble,
        lampColor: firstReview?.lampColor ?? 'grey',
        lampLabel: firstReview?.lampLabel ?? 'Unknown',
        statusLabel: null,
        ...actsNext(reviewer),
        activity: 'walking-to-review',
        quietClock: false,
        quietHours: null,
        stale: false,
        flaggedInvalid: false,
        validationIssue: null,
        task: firstReview?.task ?? null,
        approval: firstReview?.approval ?? EMPTY_APPROVAL,
        queueItems: waitingForAstra,
      };
    }

    // Boss's office: lists Ready to inspect and Decisions needed, oldest first; NEVER shows a test lamp
    const combinedQueue = [...readyToInspect, ...decisionsNeeded];
    if (readyToInspect.length > 0 && decisionsNeeded.length > 0) {
      return {
        deskId: desk.id,
        label: desk.label,
        occupant: desk.occupant,
        role: desk.role,
        enabled: desk.enabled,
        nextAction: `${readyToInspect.length} ready to inspect · ${decisionsNeeded.length} decision needed (${decisionsNeeded[0]!.taskId}).`,
        roomBubble: `${readyToInspect.length} ready · ${decisionsNeeded.length} decision`,
        lampColor: null,
        lampLabel: null,
        statusLabel: null,
        ...actsNext(boss),
        activity: 'blocked',
        quietClock: false,
        quietHours: null,
        stale: false,
        flaggedInvalid: false,
        validationIssue: null,
        task:
          evaluated.find((e) => e.task.id === decisionsNeeded[0]!.taskId)
            ?.task ?? null,
        approval:
          evaluated.find((e) => e.task.id === readyToInspect[0]!.taskId)
            ?.approval ?? EMPTY_APPROVAL,
        queueItems: combinedQueue,
      };
    }
    if (readyToInspect.length > 0) {
      const nextAction =
        readyToInspect.length === 1
          ? readyToInspect[0]!.nextAction
          : `${readyToInspect.length} PRs ready to inspect. Oldest: ${readyToInspect[0]!.taskId}.`;
      const oldestReady = evaluated.find(
        (e) => e.task.id === readyToInspect[0]!.taskId,
      );
      return {
        deskId: desk.id,
        label: desk.label,
        occupant: desk.occupant,
        role: desk.role,
        enabled: desk.enabled,
        nextAction,
        roomBubble:
          readyToInspect.length === 1
            ? oldestReady?.actorBubble ?? `Inspect ${readyToInspect[0]!.taskId}`
            : `${readyToInspect.length} ready to inspect`,
        lampColor: null,
        lampLabel: null,
        statusLabel: null,
        ...actsNext(boss),
        activity: 'idle',
        quietClock: false,
        quietHours: null,
        stale: false,
        flaggedInvalid: false,
        validationIssue: null,
        task: oldestReady?.task ?? null,
        approval: oldestReady?.approval ?? EMPTY_APPROVAL,
        queueItems: readyToInspect,
      };
    }
    if (decisionsNeeded.length > 0) {
      const nextAction =
        decisionsNeeded.length === 1
          ? decisionsNeeded[0]!.nextAction
          : `${decisionsNeeded.length} decisions needed. Oldest: ${decisionsNeeded[0]!.taskId}.`;
      const oldestDecision = evaluated.find(
        (e) => e.task.id === decisionsNeeded[0]!.taskId,
      );
      return {
        deskId: desk.id,
        label: desk.label,
        occupant: desk.occupant,
        role: desk.role,
        enabled: desk.enabled,
        nextAction,
        roomBubble:
          decisionsNeeded.length === 1
            ? oldestDecision?.actorBubble ?? `Decision: ${decisionsNeeded[0]!.taskId}`
            : `${decisionsNeeded.length} decisions needed`,
        lampColor: null,
        lampLabel: null,
        statusLabel: null,
        ...actsNext(boss),
        activity: 'blocked',
        quietClock: false,
        quietHours: null,
        stale: false,
        flaggedInvalid: false,
        validationIssue: null,
        task: oldestDecision?.task ?? null,
        approval: oldestDecision?.approval ?? EMPTY_APPROVAL,
        queueItems: decisionsNeeded,
      };
    }

    // A flagged task whose owner has no builder desk would otherwise be missing from the room
    const homeless = evaluated.find(
      (e) =>
        e.flaggedInvalid &&
        !state.desks.some((d) => d.role === 'builder' && d.id === e.task.owner),
    );
    if (homeless) {
      return {
        deskId: desk.id,
        label: desk.label,
        occupant: desk.occupant,
        role: desk.role,
        enabled: desk.enabled,
        nextAction: homeless.actorAction,
        roomBubble: homeless.actorBubble,
        lampColor: null,
        lampLabel: null,
        statusLabel: null,
        ...actsNext(boss),
        activity: 'blocked',
        quietClock: false,
        quietHours: null,
        stale: false,
        flaggedInvalid: true,
        validationIssue: homeless.validationIssue,
        task: homeless.task,
        approval: homeless.approval,
        queueItems: [],
      };
    }

    return {
      deskId: desk.id,
      label: desk.label,
      occupant: desk.occupant,
      role: desk.role,
      enabled: desk.enabled,
      nextAction: 'No PRs ready to inspect or decisions waiting.',
      roomBubble: 'All clear',
      lampColor: null,
      lampLabel: null,
      statusLabel: null,
      ...actsNext(NOBODY),
      activity: 'idle',
      quietClock: false,
      quietHours: null,
      stale: false,
      flaggedInvalid: false,
      validationIssue: null,
      task: null,
      approval: EMPTY_APPROVAL,
      queueItems: [],
    };
  });
  const desks: DeskView[] = deskViews.map((desk) => ({
    ...desk,
    lastCommitLabel: desk.task
      ? describeLastCommit(desk.task, state.refresh.snapshotAt)
      : null,
    blockerLabel: desk.task ? describeBlocker(desk.task, team) : null,
  }));

  const desksById = Object.fromEntries(
    desks.map((d) => [d.deskId, d]),
  ) as DesksById;

  return {
    fixtureId: state.id,
    fixtureLabel: state.label,
    fixtureDescription: state.description,
    repo: state.repo,
    repoUrl: state.repoUrl,
    requiredChecks: state.requiredChecks,
    stale: false,
    lastVerifiedUtc,
    lastVerifiedIso: lastVerifiedAt,
    staleNotice: null,
    snapshotAt: state.refresh.snapshotAt,
    refreshError: null,
    queueUnavailable: false,
    desks,
    desksById,
    reviewerName: reviewer.name,
    readyToInspect,
    decisionsNeeded,
    waitingForAstra,
    flaggedTasks,
  };
}
