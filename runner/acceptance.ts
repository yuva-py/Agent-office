import { advance } from './core/cycle';
import { isObject } from './core/read';
import type { Binding, Job } from './core/types';
import { memoryJournal } from './store/journal';

interface AcceptancePorts {
  snapshot: () => Promise<unknown>;
  build: (input: { feedback: string[] }) => Promise<unknown>;
  review: (input: Binding) => Promise<unknown>;
}

/**
 * The reviewer's test seam. It only renames: the seam reports a build together
 * with its local checks, which the runner performs as two steps, and it knows no
 * `paused` or `cancelled`. Every decision is made by the code real runs use.
 */
export async function runCycle(job: Job, ports: AcceptancePorts) {
  const journal = memoryJournal();
  journal.append({ type: 'run-started', run: 'acceptance', job });
  let checks: unknown;
  const { status, ...rest } = await advance(journal, {
    observe: () => ports.snapshot(),
    build: async ({ feedback }) => {
      const built = await ports.build({ feedback });
      const candidate = isObject(built) ? built.candidate : null;
      checks = isObject(candidate)
        ? { state: candidate.checks, findings: candidate.checkFindings }
        : null;
      return built;
    },
    check: async () => checks,
    review: ({ binding }) => ports.review({ ...binding }),
  });
  return {
    status: status === 'paused' || status === 'cancelled' ? 'blocked' : status,
    ...rest,
  };
}
