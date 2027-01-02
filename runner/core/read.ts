import type {
  Binding,
  CheckResult,
  CheckState,
  Observation,
  Review,
} from './types';

// Everything a step returns is untrusted until one of these has read it.

type Json = Record<string, unknown>;

const FULL_SHA = /^[0-9a-f]{40}$/;
const CHECK_STATES: readonly CheckState[] = ['pass', 'pending', 'fail', 'missing'];

export function isObject(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isFullSha(value: unknown): value is string {
  return typeof value === 'string' && FULL_SHA.test(value);
}

function isPr(value: unknown): value is number | null {
  return value === null || (Number.isSafeInteger(value) && (value as number) > 0);
}

/** Non-empty strings only, or null. */
function readFindings(value: unknown): string[] | null {
  return Array.isArray(value) &&
    value.every((item) => typeof item === 'string' && item.trim())
    ? value.map((item: string) => item.trim())
    : null;
}

/** An observation that is not complete counts as unverified. */
export function readObservation(raw: unknown): Observation | null {
  if (!isObject(raw)) return null;
  const complete =
    typeof raw.repo === 'string' &&
    isPr(raw.pr) &&
    typeof raw.planRevision === 'string' &&
    typeof raw.verified === 'boolean' &&
    typeof raw.open === 'boolean' &&
    typeof raw.merged === 'boolean' &&
    (raw.mergeable === null || typeof raw.mergeable === 'boolean') &&
    CHECK_STATES.includes(raw.checks as CheckState) &&
    ['owner', 'stage', 'branch', 'doneWhen'].every(
      (fact) => raw[fact] === undefined || typeof raw[fact] === 'string',
    ) &&
    (raw.blocker === undefined || raw.blocker === null || typeof raw.blocker === 'string') &&
    // An unverified look may not know the commits
    (raw.verified === false ||
      (isFullSha(raw.baseSha) &&
        (raw.headSha === null || isFullSha(raw.headSha))));
  return complete ? (raw as unknown as Observation) : null;
}

/** The new candidate's SHA, or why there is none to review. */
export function readCandidate(
  raw: unknown,
  baseSha: string,
  seen: readonly string[],
): { headSha: string } | { issue: string } {
  if (!isObject(raw) || raw.status !== 'completed') {
    const reason =
      isObject(raw) && typeof raw.reason === 'string' ? `: ${raw.reason}` : '';
    return { issue: `The build did not complete${reason}` };
  }
  const { candidate } = raw;
  if (!isObject(candidate) || !isFullSha(candidate.headSha)) {
    return { issue: 'The build produced no commit with a full SHA' };
  }
  if (candidate.baseSha !== baseSha) {
    return { issue: 'The new commit is not based on the expected target commit' };
  }
  // The same commit must not get a second chance with the reviewer
  if (seen.includes(candidate.headSha)) {
    return { issue: 'The builder changed nothing' };
  }
  return { headSha: candidate.headSha };
}

export function readChecks(raw: unknown): CheckResult {
  const state = isObject(raw)
    ? CHECK_STATES.find((known) => known === raw.state)
    : undefined;
  if (!state) return { state: 'missing', findings: [] };
  const findings = isObject(raw) ? readFindings(raw.findings) : null;
  return {
    state,
    findings:
      state === 'fail' && !findings?.length
        ? ['A required check failed without any output.']
        : (findings ?? []),
  };
}

/** The verdict, or why it cannot count. */
export function readReview(
  raw: unknown,
  binding: Binding,
): { review: Review } | { issue: string } {
  if (!isObject(raw)) return { issue: 'The review is not a structured verdict' };
  for (const key of Object.keys(binding) as (keyof Binding)[]) {
    if (raw[key] !== binding[key]) {
      return { issue: `The review does not match the candidate (${key})` };
    }
  }
  const findings = readFindings(raw.findings);
  if (!findings) return { issue: 'The review has unreadable findings' };
  if (raw.verdict === 'APPROVED') {
    return findings.length === 0
      ? { review: { verdict: 'APPROVED', findings } }
      : { issue: 'The review approves and lists findings at the same time' };
  }
  if (raw.verdict === 'CHANGES') {
    return findings.length > 0
      ? { review: { verdict: 'CHANGES', findings } }
      : { issue: 'The review asks for changes without naming one' };
  }
  return { issue: 'The review has an unknown verdict' };
}
