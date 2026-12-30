import type {
  CheckRun,
  Desk,
  DeskId,
  NextPerson,
  OfficeState,
  Task,
  TaskOwner,
  Verdict,
} from './types';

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
  nextPerson: NextPerson;
  since: string;
  prNumber: number | null;
}

export interface ApprovalSummary {
  status:
    | 'approved-current'
    | 'superseded-by-push'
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
  nextPerson: NextPerson;
  activity: SpriteActivity;
  quietClock: boolean;
  quietHours: number | null;
  stale: boolean;
  flaggedInvalid: boolean;
  validationIssue: string | null;
  task: Task | null;
  /** The task's latest commit as shown in the desk panel and the text view, null without a task. */
  lastCommitLabel: string | null;
  approval: ApprovalSummary;
  queueItems: QueueItem[];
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
  desksById: Record<DeskId, DeskView>;
  readyToInspect: QueueItem[];
  decisionsNeeded: QueueItem[];
  waitingForAstra: QueueItem[];
  flaggedTasks: { taskId: string; reason: string }[];
}

const MS_PER_MINUTE = 60_000;
const MS_PER_HOUR = 3_600_000;
const QUIET_CLOCK_THRESHOLD_HOURS = 24;

export function shortSha(sha: string | null | undefined): string {
  if (!sha) return 'unknown';
  return sha.slice(0, 7);
}

export function shaMatches(
  a: string | null | undefined,
  b: string | null | undefined,
): boolean {
  if (!a || !b) return false;
  return a.toLowerCase() === b.toLowerCase();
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

function ownerToActor(owner: TaskOwner): NextPerson {
  return owner === 'builder' ? 'Builder' : 'Second builder';
}

function validateTask(task: Task): string | null {
  if (task.recordIssue) {
    return task.recordIssue;
  }
  if (!task.id || !task.branch || !task.doneWhen) {
    return 'Missing required board fields (id, branch, or doneWhen)';
  }
  if (
    task.stage === 'blocked' &&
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

export function deriveApproval(task: Task): ApprovalSummary {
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

  return {
    status: 'approved-current',
    label: `Approved on ${shortSha(latestApproved.headSha)} by Astra`,
    latestApproved,
    latestCodeVerdict,
  };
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
  nextPerson: NextPerson;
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

function evaluateTask(task: Task, snapshotAt: string): EvaluatedTask {
  const approval = deriveApproval(task);
  const validationIssue = validateTask(task);
  const actor = ownerToActor(task.owner);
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

  if (validationIssue) {
    const action = `Invalid board record (${task.id}): ${validationIssue}.`;
    return {
      task,
      actorAction: action,
      actorBubble: `Invalid ${task.id}`,
      ownerDeskAction: action,
      ownerDeskBubble: `Invalid ${task.id}`,
      lampColor: 'grey',
      lampLabel: 'Unknown',
      nextPerson: 'Yuvaraj',
      ownerActivity: 'blocked',
      quietClock,
      quietHours,
      approval,
      flaggedInvalid: true,
      validationIssue,
      readyToInspect: null,
      decisionNeeded: null,
      waitingForAstra: null,
    };
  }

  const checkEval = evaluateChecks(task.checks);
  const { lampColor, lampLabel, firstFailure, firstUnproven, hasMissingOrSkipped } =
    checkEval;

  // 1. Merged — GitHub decides this, even if the board has not caught up
  if (task.stage === 'merged' || task.pr?.merged) {
    if (!task.lessonRecorded) {
      const actorAction = task.pr
        ? `PR #${task.pr.number} merged. Record the lesson.`
        : `${task.id} merged. Record the lesson.`;
      const ownerDeskAction = task.pr
        ? `Waiting for Yuvaraj to record the lesson for PR #${task.pr.number}.`
        : `Waiting for Yuvaraj to record the lesson for ${task.id}.`;
      const actorBubble = task.pr
        ? `Lesson for PR #${task.pr.number}`
        : `Lesson for ${task.id}`;
      const since = task.pr?.mergedAt ?? task.startedAt;
      return {
        task,
        actorAction,
        actorBubble,
        ownerDeskAction,
        ownerDeskBubble: 'Waiting on Yuvaraj',
        lampColor,
        lampLabel,
        nextPerson: 'Yuvaraj',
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
          nextPerson: 'Yuvaraj',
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
      nextPerson: 'None',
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
      nextPerson: 'None',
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

  // 3. Blocked on a decision
  if (task.stage === 'blocked' && task.blocker) {
    const wait = formatDuration(task.blocker.since, snapshotAt);
    const actorAction = `${task.blocker.question} Waiting ${wait}.`;
    const nextPerson = task.blocker.owner;
    const ownerActs = nextPerson === actor;
    const ownerDeskAction = ownerActs
      ? actorAction
      : `Waiting for ${nextPerson}'s decision (${wait}).`;
    const ownerDeskBubble = ownerActs
      ? `Decide ${task.id}`
      : `Waiting on ${nextPerson}`;
    const item: QueueItem = {
      taskId: task.id,
      title: task.title,
      deskId: task.owner,
      nextAction: actorAction,
      nextPerson,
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
      nextPerson,
      ownerActivity: 'blocked',
      quietClock,
      quietHours,
      approval,
      flaggedInvalid: false,
      validationIssue: null,
      readyToInspect: null,
      decisionNeeded: nextPerson === 'Yuvaraj' ? item : null,
      waitingForAstra: nextPerson === 'Astra' ? item : null,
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
      nextPerson: actor,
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
    const action = `${firstFailure.name} failed${shaSuffix}. Open test log.`;
    return {
      task,
      actorAction: action,
      actorBubble: `Fix ${firstFailure.name}`,
      ownerDeskAction: action,
      ownerDeskBubble: `Fix ${firstFailure.name}`,
      lampColor,
      lampLabel,
      nextPerson: actor,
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
    const action = `Astra requested changes${shaSuffix}. Update ${task.id}.`;
    return {
      task,
      actorAction: action,
      actorBubble: `Update ${task.id}`,
      ownerDeskAction: action,
      ownerDeskBubble: `Update ${task.id}`,
      lampColor,
      lampLabel,
      nextPerson: actor,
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

  // 6. New push after approval -> Astra owns next review; builder's desk gets a "waiting for" line
  if (approval.status === 'superseded-by-push') {
    const reviewedSha = shortSha(approval.latestCodeVerdict?.headSha);
    const newSha = shortSha(currentSha);
    const actorAction = `Astra reviewed ${reviewedSha}. Review ${newSha}.`;
    const ownerDeskAction = `Waiting for Astra's review of ${newSha}.`;
    const since =
      task.reviewRequestedAt ?? task.latestCommit?.at ?? task.startedAt;
    return {
      task,
      actorAction,
      actorBubble: `Review ${newSha}`,
      ownerDeskAction,
      ownerDeskBubble: 'Waiting on Astra',
      lampColor,
      lampLabel,
      nextPerson: 'Astra',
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
        nextPerson: 'Astra',
        since,
        prNumber: task.pr?.number ?? null,
      },
    };
  }

  // 7. Approved on exact current head -> check PR + checks readiness
  if (approval.status === 'approved-current') {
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
        nextPerson: actor,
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
        nextPerson: 'Viewer',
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
        ? `${firstUnproven.name} is ${firstUnproven.status}`
        : 'No check results';
      const action = `${proof} on ${shortSha(currentSha)}. Run required checks for PR #${task.pr.number}.`;
      return {
        task,
        actorAction: action,
        actorBubble: 'Run checks',
        ownerDeskAction: action,
        ownerDeskBubble: 'Run checks',
        lampColor,
        lampLabel,
        nextPerson: actor,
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
        nextPerson: actor,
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
        nextPerson: actor,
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
        nextPerson: actor,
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
        nextPerson: 'Viewer',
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

    // Everything matches -> Yuvaraj must inspect; builder desk shows waiting-for line
    const actorAction = `PR #${task.pr.number} passes on ${shortSha(currentSha)}. Inspect on GitHub.`;
    const ownerDeskAction = `Waiting for Yuvaraj to inspect PR #${task.pr.number}.`;
    const since = approval.latestApproved?.at ?? task.startedAt;
    return {
      task,
      actorAction,
      actorBubble: `Inspect PR #${task.pr.number}`,
      ownerDeskAction,
      ownerDeskBubble: 'Waiting on Yuvaraj',
      lampColor,
      lampLabel,
      nextPerson: 'Yuvaraj',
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
        nextPerson: 'Yuvaraj',
        since,
        prNumber: task.pr.number,
      },
      decisionNeeded: null,
      waitingForAstra: null,
    };
  }

  // 8. Stage: review (waiting for Astra's initial code review)
  if (task.stage === 'review') {
    const sha = shortSha(currentSha);
    const actorAction = task.pr
      ? `Review PR #${task.pr.number} on ${sha}.`
      : `Review ${task.id}.`;
    const ownerDeskAction = `Waiting for Astra's review of ${sha}.`;
    const since =
      task.reviewRequestedAt ?? task.latestCommit?.at ?? task.startedAt;
    return {
      task,
      actorAction,
      actorBubble: `Review ${sha}`,
      ownerDeskAction,
      ownerDeskBubble: 'Waiting on Astra',
      lampColor,
      lampLabel,
      nextPerson: 'Astra',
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
        nextPerson: 'Astra',
        since,
        prNumber: task.pr?.number ?? null,
      },
    };
  }

  // 9. Stage: tests (Astra writes failing acceptance tests first)
  if (task.stage === 'tests') {
    const actorAction = `Write failing acceptance tests for ${task.id}.`;
    return {
      task,
      actorAction,
      actorBubble: `Tests for ${task.id}`,
      ownerDeskAction: `Waiting for Astra's acceptance tests for ${task.id}.`,
      ownerDeskBubble: 'Waiting on Astra',
      lampColor,
      lampLabel,
      nextPerson: 'Astra',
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
        nextPerson: 'Astra',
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
        ownerDeskAction: `Waiting for Astra's plan verdict for ${task.id}.`,
        ownerDeskBubble: 'Waiting on Astra',
        lampColor,
        lampLabel,
        nextPerson: 'Astra',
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
          nextPerson: 'Astra',
          since: task.reviewRequestedAt ?? task.startedAt,
          prNumber: task.pr?.number ?? null,
        },
      };
    }
    if (latestPlan.verdict === 'PLAN_CHANGES') {
      const action = `Revise plan for ${task.id} after Astra feedback.`;
      return {
        task,
        actorAction: action,
        actorBubble: `Revise ${task.id} plan`,
        ownerDeskAction: action,
        ownerDeskBubble: `Revise ${task.id} plan`,
        lampColor,
        lampLabel,
        nextPerson: actor,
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
      nextPerson: actor,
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
    nextPerson: actor,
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
        nextPerson: 'Viewer',
        activity: 'unknown',
        quietClock: false,
        quietHours: null,
        stale: true,
        flaggedInvalid: false,
        validationIssue: null,
        task: null,
        lastCommitLabel: 'Unknown',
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
    ) as Record<DeskId, DeskView>;

    return {
      fixtureId: state.id,
      fixtureLabel: state.label,
      fixtureDescription: state.description,
      repo: state.repo,
      repoUrl: state.repoUrl,
      stale: true,
      lastVerifiedUtc,
      lastVerifiedIso: lastVerifiedAt,
      staleNotice: staleLine,
      snapshotAt: state.refresh.snapshotAt,
      refreshError: state.refresh.error ?? 'Refresh failed.',
      queueUnavailable: true,
      desks,
      desksById,
      readyToInspect: [],
      decisionsNeeded: [],
      waitingForAstra: [],
      flaggedTasks: [],
    };
  }

  const evaluated = state.tasks.map((task) =>
    evaluateTask(task, state.refresh.snapshotAt),
  );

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
    if (ev.nextPerson === 'None') return 2;
    return ev.decisionNeeded && ev.task.stage !== 'blocked' ? 1 : 0;
  };
  const taskByOwner = new Map<TaskOwner, EvaluatedTask>();
  for (const ev of evaluated) {
    const shown = taskByOwner.get(ev.task.owner);
    if (!shown || deskRank(ev) < deskRank(shown)) {
      taskByOwner.set(ev.task.owner, ev);
    }
  }

  const firstAstraEval =
    waitingForAstra.length > 0
      ? evaluated.find((e) => e.task.id === waitingForAstra[0]!.taskId) ?? null
      : null;

  const deskViews = state.desks.map((desk): Omit<DeskView, 'lastCommitLabel'> => {
    if (desk.id === 'builder' || desk.id === 'second-builder') {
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
          nextPerson: 'None',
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
        nextPerson: ev.nextPerson,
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

    if (desk.id === 'astra') {
      if (firstAstraEval) {
        return {
          deskId: desk.id,
          label: desk.label,
          occupant: desk.occupant,
          role: desk.role,
          enabled: desk.enabled,
          nextAction: firstAstraEval.actorAction,
          roomBubble: firstAstraEval.actorBubble,
          lampColor: firstAstraEval.lampColor,
          lampLabel: firstAstraEval.lampLabel,
          statusLabel: null,
          nextPerson: 'Astra',
          activity: 'walking-to-review',
          quietClock: firstAstraEval.quietClock,
          quietHours: firstAstraEval.quietHours,
          stale: false,
          flaggedInvalid: false,
          validationIssue: null,
          task: firstAstraEval.task,
          approval: firstAstraEval.approval,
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
        nextPerson: 'None',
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
          nextAction: 'No tasks waiting for Astra.',
          roomBubble: 'Available',
          lampColor: null,
          lampLabel: null,
          statusLabel: 'Available',
          nextPerson: 'None',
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
          : `${waitingForAstra.length} tasks waiting for Astra. Next: ${waitingForAstra[0]!.taskId}.`;
      const roomBubble =
        waitingForAstra.length === 1
          ? firstAstraEval?.actorBubble ?? `Review ${waitingForAstra[0]!.taskId}`
          : `${waitingForAstra.length} reviews waiting`;
      return {
        deskId: desk.id,
        label: desk.label,
        occupant: desk.occupant,
        role: desk.role,
        enabled: desk.enabled,
        nextAction,
        roomBubble,
        lampColor: firstAstraEval?.lampColor ?? 'grey',
        lampLabel: firstAstraEval?.lampLabel ?? 'Unknown',
        statusLabel: null,
        nextPerson: 'Astra',
        activity: 'walking-to-review',
        quietClock: false,
        quietHours: null,
        stale: false,
        flaggedInvalid: false,
        validationIssue: null,
        task: firstAstraEval?.task ?? null,
        approval: firstAstraEval?.approval ?? EMPTY_APPROVAL,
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
        nextPerson: 'Yuvaraj',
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
        nextPerson: 'Yuvaraj',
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
        nextPerson: 'Yuvaraj',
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
      nextPerson: 'None',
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
  }));

  const desksById = Object.fromEntries(
    desks.map((d) => [d.deskId, d]),
  ) as Record<DeskId, DeskView>;

  return {
    fixtureId: state.id,
    fixtureLabel: state.label,
    fixtureDescription: state.description,
    repo: state.repo,
    repoUrl: state.repoUrl,
    stale: false,
    lastVerifiedUtc,
    lastVerifiedIso: lastVerifiedAt,
    staleNotice: null,
    snapshotAt: state.refresh.snapshotAt,
    refreshError: null,
    queueUnavailable: false,
    desks,
    desksById,
    readyToInspect,
    decisionsNeeded,
    waitingForAstra,
    flaggedTasks,
  };
}
