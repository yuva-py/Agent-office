import { createHash } from 'node:crypto';
import { isObject } from '../core/read';
import { isPlainPath } from '../workspace/paths';
import { readCheckEntries } from '../../src/state/checks';
import type { CheckEntry } from '../../src/state/checks';
import { findBuilder, holderOf, PILOT_TEAM, teamIssue } from '../../src/state/team';
import type { TeamMember } from '../../src/state/types';
import type { CheckCommand, DependencyRules } from '../checks/checks';

export interface AgentChoice {
  /** The member this agent works as. Board records and verdicts use this ID. */
  id: string;
  name: string;
  adapter: string;
  model?: string;
}

/** Everything Yuvaraj decides about a run. Agents never see or write it. */
export interface RunSettings {
  repo: string;
  task: string;
  baseBranch: string;
  mailboxBranch: string;
  team?: TeamMember[];
  builder: AgentChoice;
  reviewer: AgentChoice;
  allowedPaths: string[];
  allowedConfig: string[];
  checks: CheckCommand[];
  dependencies: DependencyRules | null;
  /** The checks that GitHub must report. A plain name means from GitHub Actions. */
  requiredChecks: CheckEntry[];
  maxFixes: number;
  minutes: { build: number; review: number; check: number };
  allowApiKeys: boolean;
  maxBudgetUsd?: number;
}

export class RunFileError extends Error {}

const MAX_FIXES = 5;
const DEFAULTS = {
  baseBranch: 'main',
  mailboxBranch: 'office/mailbox',
  allowedConfig: [],
  dependencies: null,
  maxFixes: 2,
  minutes: { build: 30, review: 20, check: 10 },
  allowApiKeys: false,
};
const KNOWN = [
  'repo', 'task', 'baseBranch', 'mailboxBranch', 'team', 'builder', 'reviewer',
  'allowedPaths', 'allowedConfig', 'checks', 'dependencies', 'requiredChecks',
  'maxFixes', 'minutes', 'allowApiKeys', 'maxBudgetUsd',
];

const text = (value: unknown): value is string =>
  typeof value === 'string' && value.trim() === value && value !== '';
const texts = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every(text);
const minutes = (value: unknown) =>
  typeof value === 'number' && value > 0 && value <= 240;
// Names that Git reads as a name only, never as an option or a range
const branch = (value: unknown) =>
  text(value) && /^[A-Za-z0-9_][\w./-]*$/.test(value) && !value.includes('..');

function agent(value: unknown, where: string): AgentChoice {
  need(
    isObject(value) &&
      text(value.id) && text(value.name) && text(value.adapter) &&
      (value.model === undefined || text(value.model)),
    `${where} needs an id, a name and an adapter`,
  );
  return value as unknown as AgentChoice;
}

function need(condition: unknown, problem: string): asserts condition {
  if (!condition) throw new RunFileError(`The run file is not usable: ${problem}.`);
}

/** Reads a run file strictly: a typing error must not loosen a rule. */
export function readRunFile(content: string): RunSettings {
  let raw: unknown;
  try {
    raw = JSON.parse(content);
  } catch {
    need(false, 'it is not valid JSON');
  }
  need(isObject(raw), 'it is not a JSON object');
  const unknown = Object.keys(raw).filter((key) => !KNOWN.includes(key));
  need(unknown.length === 0, `it has unknown settings (${unknown.join(', ')})`);
  const file: Record<string, unknown> = { ...DEFAULTS, ...raw };

  need(text(file.repo) && /^[\w.-]+\/[\w.-]+$/.test(file.repo), 'repo must be "owner/name"');
  need(text(file.task) && /^[A-Za-z0-9][\w-]*$/.test(file.task), 'task must be a task ID');
  need(branch(file.baseBranch), 'baseBranch is not a branch name');
  need(branch(file.mailboxBranch), 'mailboxBranch is not a branch name');
  const builder = agent(file.builder, 'builder');
  const reviewer = agent(file.reviewer, 'reviewer');
  need(texts(file.allowedPaths) && file.allowedPaths.length > 0, 'allowedPaths is empty');
  need(texts(file.allowedConfig), 'allowedConfig is not a list of paths');
  for (const path of [...file.allowedPaths, ...file.allowedConfig]) {
    need(isPlainPath(path), `"${path}" is not a plain path`);
  }
  need(
    Array.isArray(file.checks) && file.checks.length > 0 &&
      file.checks.every((check) =>
        isObject(check) && text(check.name) && texts(check.command) && check.command.length > 0),
    'checks needs at least one name and command',
  );
  need(
    file.dependencies === null ||
      (isObject(file.dependencies) &&
        texts(file.dependencies.install) && file.dependencies.install.length > 0 &&
        texts(file.dependencies.inputs) && file.dependencies.inputs.length > 0),
    'dependencies needs an install command and its input files',
  );
  try {
    readCheckEntries(file.requiredChecks, 'requiredChecks');
  } catch (error) {
    need(false, (error as Error).message);
  }
  need(
    Number.isSafeInteger(file.maxFixes) &&
      (file.maxFixes as number) >= 0 && (file.maxFixes as number) <= MAX_FIXES,
    `maxFixes must be a whole number from 0 to ${MAX_FIXES}`,
  );
  need(isObject(file.minutes), 'minutes is not an object');
  file.minutes = { ...DEFAULTS.minutes, ...file.minutes };
  need(
    Object.keys(file.minutes as object).length === 3 &&
      Object.values(file.minutes as object).every(minutes),
    'minutes may set build, review and check, each up to 240',
  );
  need(typeof file.allowApiKeys === 'boolean', 'allowApiKeys must be true or false');
  need(
    file.maxBudgetUsd === undefined ||
      (typeof file.maxBudgetUsd === 'number' && file.maxBudgetUsd > 0),
    'maxBudgetUsd must be above zero',
  );

  need(
    file.team === undefined ||
      (Array.isArray(file.team) &&
        file.team.every((m) => isObject(m) && text(m.id) && text(m.name) && text(m.role))),
    'team is not a list of members',
  );
  const team = (file.team as TeamMember[] | undefined) ?? [...PILOT_TEAM];
  const badTeam = teamIssue(team);
  need(!badTeam, `the team cannot be used, ${badTeam}`);
  need(findBuilder(team, builder.id), `"${builder.id}" is not a builder on the team`);
  need(
    holderOf(team, 'reviewer').id === reviewer.id,
    `"${reviewer.id}" is not the reviewer on the team`,
  );
  return file as unknown as RunSettings;
}

/** Changes whenever any setting changes. */
export function settingsDigest(settings: RunSettings): string {
  const sorted = (value: unknown): unknown =>
    Array.isArray(value)
      ? value.map(sorted)
      : isObject(value)
        ? Object.fromEntries(
            Object.keys(value).sort().map((key) => [key, sorted(value[key])]),
          )
        : value;
  return createHash('sha256').update(JSON.stringify(sorted(settings))).digest('hex');
}
