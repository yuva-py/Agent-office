/** What a run is allowed to work on. Fixed when the run starts. */
export interface Job {
  task: string;
  repo: string;
  /** Null for new work. A PR opened later is linked through the board. */
  pr: number | null;
  planRevision: string;
  /** Git blob of the approved plan text. */
  planBlob?: string;
  /** Tip of the target branch. Every candidate must contain it. */
  baseSha: string;
  /** Where the first build starts: the PR or branch head, or the base. */
  startSha: string;
  /** The task's branch on the board, where Yuvaraj will publish. */
  branch?: string;
  /** False for new work: then the branch may still be missing later. */
  branchExists?: boolean;
  /** The goal that the work is built and reviewed against. */
  doneWhen?: string;
  builder: string;
  reviewer: string;
  maxFixes: number;
  /** Check and review the starting commit as it is, before any build. */
  reviewFirst?: boolean;
  /** Fake agents. Such a run never counts for a real repository. */
  simulated?: boolean;
}

export type CheckState = 'pass' | 'pending' | 'fail' | 'missing';

/** One fresh, independent look at the repository. Never a claim by an agent. */
export interface Observation {
  repo: string;
  pr: number | null;
  planRevision: string;
  planBlob?: string;
  baseSha: string;
  headSha: string | null;
  /** False when the facts could not be established, which may pass. */
  verified: boolean;
  open: boolean;
  merged: boolean;
  mergeable: boolean | null;
  checks: CheckState;
  cancelled?: boolean;
  branch?: string;
  doneWhen?: string;
  /** Who works on the task and where it stands, from the board. */
  owner?: string;
  stage?: string;
  /** What the task waits for. Any blocker is a hold. */
  blocker?: string | null;
  /** Why `verified` is false. */
  reason?: string;
  /** A definite problem, such as a changed plan. Waiting does not help. */
  issue?: string;
  /** The published verdict asks for changes on the current head. */
  objection?: string;
  simulated?: boolean;
  /** Facts worth showing that decide nothing. */
  notes?: string[];
}

/** Exactly what a review covers. Set by the runner, never by an agent. */
export interface Binding {
  repo: string;
  pr: number | null;
  planRevision: string;
  baseSha: string;
  headSha: string;
}

export interface CheckResult {
  state: CheckState;
  findings: string[];
}

export interface Review {
  verdict: 'APPROVED' | 'CHANGES';
  findings: string[];
}

export interface Round {
  parentSha: string;
  feedback: string[];
  headSha?: string;
  checks?: CheckResult;
  review?: Review;
  /** Why the round cannot continue. */
  issue?: string;
}

export type WorkStep =
  | { kind: 'observe'; op: string }
  | {
      kind: 'build';
      op: string;
      round: number;
      parentSha: string;
      feedback: string[];
    }
  | { kind: 'check'; op: string; round: number; headSha: string }
  | {
      kind: 'review';
      op: string;
      round: number;
      binding: Binding;
      /** The reviewer's own findings on the previous candidate. */
      earlierFindings: string[];
    };

export type Step =
  | WorkStep
  /** The log ends inside this step. */
  | { kind: 'recover'; step: WorkStep }
  | { kind: 'stop'; outcome: Outcome };

export type OutcomeStatus =
  | 'reviewed-locally'
  | 'ready'
  | 'paused'
  | 'blocked'
  | 'merged'
  | 'cancelled';

export interface Outcome {
  status: OutcomeStatus;
  reason: string;
  /** The candidate with a clean local review, if there is one. */
  reviewedSha?: string;
  /** Only with `ready`: that candidate, seen on GitHub a moment ago. */
  approvedSha?: string;
}

export type EventBody =
  | { type: 'run-started'; run: string; job: Job; details?: unknown }
  | { type: 'step-started'; step: WorkStep }
  | { type: 'step-finished'; op: string; result: unknown }
  | {
      type: 'step-failed';
      op: string;
      reason: string;
      /** It is unknown how far the step got. */
      interrupted?: boolean;
    }
  /** Proven: the log names an agent step that never began. It is decided anew. */
  | { type: 'step-not-launched'; op: string }
  /** Yuvaraj chose to run an agent step again. */
  | { type: 'step-abandoned'; op: string }
  /** A later command picked the run up. Old observations no longer count. */
  | { type: 'resumed'; command: string; details?: unknown }
  | { type: 'outcome'; outcome: Outcome };

export type RunEvent = EventBody & { v: 1; seq: number; at: string };
