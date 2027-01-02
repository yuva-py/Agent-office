export type BoardStage =
  | 'todo'
  | 'tests'
  | 'plan'
  | 'building'
  | 'review'
  | 'changes'
  | 'blocked'
  | 'merged'
  | 'cancelled';

/** A place in the office that belongs to nobody's ID. */
export type PlaceId = 'meeting-table' | 'boss-office';

/** A member's ID, or a place. */
export type DeskId = string;

export type DeskRole = 'builder' | 'reviewer' | PlaceId;

export type MemberRole = 'builder' | 'reviewer' | 'boss';

export interface TeamMember {
  /** Stable: used in board records, blockers and review folders. */
  id: string;
  /** For display only. It can change, and two people may share one. */
  name: string;
  role: MemberRole;
}

export type CheckStatus = 'pass' | 'fail' | 'pending' | 'skipped' | 'missing';

export type VerdictKind = 'plan' | 'code';

export type VerdictValue = 'PLAN_OK' | 'PLAN_CHANGES' | 'APPROVED' | 'CHANGES';

export interface Desk {
  id: DeskId;
  label: string;
  occupant: string;
  role: DeskRole;
  enabled: boolean;
}

export interface TaskBlocker {
  /** A member's ID. Older records hold a pilot name. */
  owner: string;
  question: string;
  since: string; // ISO-8601 UTC timestamp
  resumeStage?: BoardStage;
}

export interface CommitInfo {
  sha: string;
  message: string;
  author: string;
  at: string; // ISO-8601 UTC timestamp
}

export interface CheckRun {
  name: string;
  status: CheckStatus;
  url?: string;
  detail?: string;
  /** Slug of the GitHub App that reported it, only for display. It can change. */
  app?: string;
  /** ID of that app, or of the app that should have reported a missing check. */
  appId?: number;
  /** False when the result is only shown. Absent in sample data, where all count. */
  counts?: boolean;
  /** Why it does not count, such as "not required". */
  ignored?: string;
}

/** A check that has to pass, and the only app that is trusted to report it. */
export interface CheckRule {
  name: string;
  appId: number;
}

export interface PullRequestInfo {
  number: number;
  url: string;
  headSha: string;
  baseBranch: string;
  /**
   * Tip of `baseBranch`, read from the branch itself. Null when there is no such branch,
   * absent when it was not read. GitHub's own `base.sha` can lag behind it.
   */
  targetSha?: string | null;
  state?: 'open' | 'closed';
  draft?: boolean;
  mergeable?: boolean | null;
  merged?: boolean;
  mergedAt?: string;
}

export interface Verdict {
  task: string;
  sequence: number;
  kind: VerdictKind;
  verdict: VerdictValue;
  pr?: number;
  headSha?: string;
  /** Tip of the target branch that the reviewed head was based on. Older verdicts lack it. */
  baseSha?: string;
  planRevision?: string;
  reviewer: string;
  publishedBy: string;
  at: string; // ISO-8601 UTC timestamp
  lesson?: string;
  note?: string;
}

export interface Task {
  id: string;
  title: string;
  /** A builder's ID. */
  owner: string;
  stage: BoardStage;
  branch: string;
  pr: PullRequestInfo | null;
  doneWhen: string;
  blocker: TaskBlocker | null;
  latestCommit: CommitInfo | null;
  checks: CheckRun[];
  verdicts: Verdict[];
  planRevision?: string;
  lessonRecorded?: boolean;
  startedAt: string; // ISO-8601 UTC timestamp
  reviewRequestedAt?: string; // ISO-8601 UTC timestamp
  /** Set by a source when the board record or a verdict file is missing or clashing. */
  recordIssue?: string;
}

export interface RefreshState {
  status: 'ok' | 'failed';
  lastVerifiedAt: string | null; // ISO-8601 UTC timestamp, null if never verified
  snapshotAt: string; // ISO-8601 UTC timestamp for deterministic relative timing
  error?: string;
}

export interface OfficeState {
  id: string;
  label: string;
  description: string;
  repo: string;
  /** The mailbox commit that the tasks were read from. */
  mailboxSha?: string;
  repoUrl: string;
  refresh: RefreshState;
  /** What has to pass in this repository. Absent in sample data. */
  requiredChecks?: readonly CheckRule[];
  /** The configured team, absent for the pilot team. */
  team?: readonly TeamMember[];
  desks: Desk[];
  tasks: Task[];
}
