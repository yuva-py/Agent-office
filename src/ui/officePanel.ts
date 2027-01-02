import { checkWarning, describeReporter, describeRule } from '../state/checks';
import type { CheckRun, DeskId } from '../state/types';
import { shortSha } from '../state/view';
import type { DeskView, LampColor, OfficeView, QueueItem } from '../state/view';

const LAMP_GLYPHS: Record<LampColor, string> = {
  green: '✓',
  amber: '!',
  red: '✕',
  grey: '?',
};

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function createLampBadge(color: LampColor, label: string): HTMLSpanElement {
  const badge = el('span', `lamp-badge lamp-badge--${color}`);
  const glyph = el('span', 'lamp-glyph', LAMP_GLYPHS[color]);
  glyph.setAttribute('aria-hidden', 'true');
  const text = el('span', undefined, label);
  badge.append(glyph, text);
  return badge;
}

function createStatusBadge(desk: DeskView): HTMLElement | null {
  if (desk.lampColor && desk.lampLabel) {
    return createLampBadge(desk.lampColor, desk.lampLabel);
  }
  if (desk.statusLabel) {
    const cls =
      desk.statusLabel === 'Not enabled'
        ? 'availability-badge availability-badge--disabled'
        : 'availability-badge';
    return el('span', cls, desk.statusLabel);
  }
  return null;
}

function createSafeRepoLink(
  url: string,
  label: string,
  repoUrl: string,
): HTMLElement {
  if (url.startsWith(repoUrl)) {
    const a = el('a', 'repo-link', label);
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    return a;
  }
  return el('span', undefined, label);
}

function renderQueueList(
  items: QueueItem[],
  emptyText: string,
  unavailable: boolean,
  onSelectDesk: (deskId: DeskId) => void,
): HTMLElement {
  if (unavailable) {
    return el(
      'p',
      'queue-unavailable',
      'Queue unavailable — current state unknown.',
    );
  }
  if (items.length === 0) {
    return el('p', 'muted', emptyText);
  }
  const ol = el('ol', 'queue-list');
  ol.setAttribute('role', 'list');
  for (const item of items) {
    const li = el('li', 'queue-item');
    const btn = el('button', 'queue-select-btn');
    btn.type = 'button';
    btn.addEventListener('click', () => onSelectDesk(item.deskId));

    const header = el(
      'span',
      'queue-item-header',
      `${item.taskId} · ${item.title}`,
    );
    const action = el('span', 'queue-item-action', item.nextAction);
    btn.append(header, action);
    li.append(btn);
    ol.append(li);
  }
  return ol;
}

export function renderStationButtons(
  container: HTMLElement,
  view: OfficeView,
  selectedDeskId: DeskId,
  onSelectDesk: (deskId: DeskId) => void,
): void {
  container.replaceChildren();

  view.desks.forEach((desk, index) => {
    const btn = el(
      'button',
      `station-btn${desk.deskId === selectedDeskId ? ' is-selected' : ''}`,
    );
    btn.type = 'button';
    btn.setAttribute('aria-pressed', String(desk.deskId === selectedDeskId));
    btn.dataset.deskId = desk.deskId;

    const top = el('span', 'station-btn-top');
    top.append(el('span', 'station-btn-name', desk.label));
    const badge = createStatusBadge(desk);
    if (badge) {
      top.append(badge);
    }
    const sub = el('span', 'station-btn-sub', `Next: ${desk.nextPerson}`);
    btn.append(top, sub);

    btn.addEventListener('click', () => onSelectDesk(desk.deskId));
    btn.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
        e.preventDefault();
        const nextIdx = (index + 1) % view.desks.length;
        const nextDesk = view.desks[nextIdx]!;
        onSelectDesk(nextDesk.deskId);
        const nextBtn = container.querySelector<HTMLButtonElement>(
          `[data-desk-id="${nextDesk.deskId}"]`,
        );
        nextBtn?.focus();
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
        e.preventDefault();
        const prevIdx = (index - 1 + view.desks.length) % view.desks.length;
        const prevDesk = view.desks[prevIdx]!;
        onSelectDesk(prevDesk.deskId);
        const prevBtn = container.querySelector<HTMLButtonElement>(
          `[data-desk-id="${prevDesk.deskId}"]`,
        );
        prevBtn?.focus();
      }
    });

    container.append(btn);
  });
}

function createCheckList(checks: readonly CheckRun[]): HTMLUListElement {
  const ul = el('ul', 'checks-list');
  ul.setAttribute('role', 'list');
  for (const check of checks) {
    const li = el('li', 'check-row');
    const lampColor: LampColor =
      check.status === 'pass'
        ? 'green'
        : check.status === 'fail'
          ? 'red'
          : check.status === 'pending'
            ? 'amber'
            : 'grey';
    const label =
      check.status === 'pass'
        ? 'Pass'
        : check.status === 'fail'
          ? 'Fail'
          : check.status === 'pending'
            ? 'Pending'
            : check.status === 'missing'
              ? 'Missing'
              : 'Skipped';
    li.append(
      createLampBadge(lampColor, label),
      el('span', 'check-name', check.name),
    );
    // Sample data names no apps
    const reporter =
      check.counts === undefined
        ? undefined
        : `${check.status === 'missing' ? 'expected from' : 'from'} ${describeReporter(check)}`;
    for (const text of [reporter, check.detail, check.ignored]) {
      if (text) li.append(el('span', 'check-detail', text));
    }
    ul.append(li);
  }
  return ul;
}

export function renderDetailPanel(
  container: HTMLElement,
  view: OfficeView,
  desk: DeskView,
  onSelectDesk: (deskId: DeskId) => void,
): void {
  container.replaceChildren();

  const header = el('div', 'detail-header');
  const titleWrap = el('div');
  titleWrap.append(
    el('h2', 'detail-title', desk.label),
    el('p', 'detail-subtitle', desk.occupant),
  );
  header.append(titleWrap);
  const badge = createStatusBadge(desk);
  if (badge) {
    header.append(badge);
  }
  container.append(header);

  // Next-action callout
  const callout = el(
    'div',
    `next-action-box${desk.stale ? ' next-action-box--stale' : ''}`,
  );
  callout.append(
    el('p', 'next-action-label', `Next actor: ${desk.nextPerson}`),
    el('p', 'next-action-text', desk.nextAction),
  );
  if (desk.quietClock && desk.quietHours !== null) {
    callout.append(
      el(
        'p',
        'quiet-note',
        `Quiet clock: ${desk.quietHours}h since the last commit.`,
      ),
    );
  }
  container.append(callout);

  // Last refreshed fact (always shown per SPEC-v0.4)
  const refreshDl = el('dl', 'facts-list');
  const addFact = (term: string, value: string | HTMLElement) => {
    const dt = el('dt', undefined, term);
    const dd = el('dd');
    if (typeof value === 'string') {
      dd.textContent = value;
    } else {
      dd.append(value);
    }
    refreshDl.append(dt, dd);
  };

  addFact(
    'Last verified',
    view.lastVerifiedIso
      ? `${view.lastVerifiedUtc} (${view.lastVerifiedIso})`
      : 'Never',
  );

  if (view.stale) {
    addFact('Refresh status', view.refreshError ?? 'Failed');
    addFact('Latest commit', desk.lastCommitLabel ?? '—');
    container.append(refreshDl);
    container.append(
      el(
        'p',
        'queue-unavailable',
        'Stale snapshot: queues and task details are hidden so stale data never looks clear.',
      ),
    );
    return;
  }

  // Boss's office queues
  if (desk.deskId === 'boss-office') {
    container.append(refreshDl);

    const readySection = el('div', 'detail-section');
    readySection.append(
      el('h3', undefined, `Ready to inspect (${view.readyToInspect.length})`),
      renderQueueList(
        view.readyToInspect,
        'No PRs ready to inspect.',
        view.queueUnavailable,
        onSelectDesk,
      ),
    );

    const decisionSection = el('div', 'detail-section');
    decisionSection.append(
      el('h3', undefined, `Decisions needed (${view.decisionsNeeded.length})`),
      renderQueueList(
        view.decisionsNeeded,
        'No decisions needed right now.',
        view.queueUnavailable,
        onSelectDesk,
      ),
    );

    container.append(readySection, decisionSection);
    return;
  }

  // Meeting table queue
  if (desk.deskId === 'meeting-table') {
    container.append(refreshDl);

    const waitSection = el('div', 'detail-section');
    waitSection.append(
      el('h3', undefined, `Waiting for ${view.reviewerName} (${view.waitingForAstra.length})`),
      renderQueueList(
        view.waitingForAstra,
        `No tasks waiting for ${view.reviewerName}.`,
        view.queueUnavailable,
        onSelectDesk,
      ),
    );
    container.append(waitSection);
    return;
  }

  // Task details for builders and the reviewer
  const task = desk.task;
  if (!task) {
    container.append(refreshDl);
    container.append(
      el(
        'p',
        'muted',
        desk.enabled
          ? 'Desk is available — no active task assigned.'
          : 'Desk is not enabled for this snapshot.',
      ),
    );
    return;
  }

  addFact('Task', `${task.id} — ${task.title}`);
  addFact('Stage', task.stage);
  addFact('Branch', task.branch);
  addFact('Done when', task.doneWhen);

  addFact('Latest commit', desk.lastCommitLabel ?? '—');

  if (task.pr) {
    const prWrap = el('span', 'pr-summary');
    prWrap.append(
      createSafeRepoLink(
        task.pr.url,
        `PR #${task.pr.number} (${shortSha(task.pr.headSha)} → ${task.pr.baseBranch})`,
        view.repoUrl,
      ),
    );
    if (task.pr.draft) {
      prWrap.append(el('span', 'tag', 'Draft'));
    }
    if (task.pr.merged) {
      prWrap.append(el('span', 'tag', 'Merged'));
    }
    addFact('Pull request', prWrap);
  } else {
    addFact('Pull request', 'No PR opened');
  }

  addFact('Approval', desk.approval.label);

  if (desk.blockerLabel) {
    addFact('Blocker', desk.blockerLabel);
  }

  container.append(refreshDl);

  // Checks section
  const checksSection = el('div', 'detail-section');
  checksSection.append(el('h3', undefined, 'Checks'));
  if (view.requiredChecks) {
    const rules = view.requiredChecks.map(describeRule).join(', ');
    checksSection.append(el('p', 'muted', `Required in this repository: ${rules}.`));
  }
  if (task.checks.length === 0) {
    checksSection.append(el('p', 'muted', 'No checks reported.'));
  } else {
    const counting = task.checks.filter(({ counts }) => counts !== false);
    const others = task.checks.filter(({ counts }) => counts === false);
    if (counting.length > 0) checksSection.append(createCheckList(counting));
    if (others.length > 0) {
      const group = el('div', 'checks-ignored');
      group.append(
        el('h4', undefined, 'Not counted'),
        el('p', 'muted', 'These results do not decide whether a PR is ready.'),
        createCheckList(others),
      );
      checksSection.append(group);
    }
  }
  container.append(checksSection);

  // Verdict history section
  const verdictSection = el('div', 'detail-section');
  verdictSection.append(el('h3', undefined, 'Verdict history'));
  if (task.verdicts.length === 0) {
    verdictSection.append(el('p', 'muted', 'No verdicts published yet.'));
  } else {
    const ol = el('ol', 'verdict-list');
    for (const v of task.verdicts) {
      const li = el('li', 'verdict-row');
      const shaText = v.headSha ? ` on ${shortSha(v.headSha)}` : '';
      const revText = v.planRevision ? ` (${v.planRevision})` : '';
      li.append(
        el(
          'strong',
          undefined,
          `#${v.sequence} ${v.verdict}${shaText}${revText}`,
        ),
      );
      if (v.lesson) {
        li.append(el('span', 'verdict-note', `Proposed lesson: ${v.lesson}`));
      }
      if (v.note) {
        li.append(el('span', 'verdict-note', v.note));
      }
      ol.append(li);
    }
    verdictSection.append(ol);
  }
  container.append(verdictSection);
}

export function renderTextView(
  queuesContainer: HTMLElement,
  tableBody: HTMLElement,
  view: OfficeView,
  selectedDeskId: DeskId,
  onSelectDesk: (deskId: DeskId) => void,
): void {
  queuesContainer.replaceChildren();

  const cards: { title: string; items: QueueItem[]; empty: string }[] = [
    {
      title: 'Ready to inspect (Boss)',
      items: view.readyToInspect,
      empty: 'No changes ready to inspect.',
    },
    {
      title: 'Decisions needed (Boss)',
      items: view.decisionsNeeded,
      empty: 'No decisions waiting.',
    },
    {
      title: `Waiting for ${view.reviewerName} (Meeting table)`,
      items: view.waitingForAstra,
      empty: `No tasks waiting for ${view.reviewerName}.`,
    },
  ];

  for (const card of cards) {
    const box = el('div', 'summary-card');
    box.append(
      el(
        'h3',
        undefined,
        view.queueUnavailable
          ? `${card.title} — Unavailable`
          : `${card.title} (${card.items.length})`,
      ),
      renderQueueList(
        card.items,
        card.empty,
        view.queueUnavailable,
        onSelectDesk,
      ),
    );
    queuesContainer.append(box);
  }

  tableBody.replaceChildren();

  for (const desk of view.desks) {
    const tr = el(
      'tr',
      desk.deskId === selectedDeskId ? 'is-selected-row' : undefined,
    );

    const th = el('th');
    th.scope = 'row';
    th.append(
      el('span', 'table-desk-name', desk.label),
      el('span', 'table-desk-occupant', desk.occupant),
    );

    const taskTd = el(
      'td',
      undefined,
      desk.task ? `${desk.task.id}: ${desk.task.title}` : '—',
    );

    const commitTd = el('td', undefined, desk.lastCommitLabel ?? '—');

    const lampTd = el('td');
    const badge = createStatusBadge(desk);
    if (badge) {
      lampTd.append(badge);
      const warning = desk.task && desk.lampLabel ? checkWarning(desk.task.checks) : null;
      if (warning) lampTd.append(el('span', 'check-warning', warning));
    } else {
      lampTd.append(el('span', 'muted', '—'));
    }

    const actionTd = el('td', undefined, desk.nextAction);
    const nextTd = el('td', undefined, desk.nextPerson);

    const inspectTd = el('td');
    const inspectBtn = el('button', 'table-inspect-btn', 'Inspect');
    inspectBtn.type = 'button';
    inspectBtn.setAttribute('aria-label', `Inspect ${desk.label}`);
    inspectBtn.addEventListener('click', () => onSelectDesk(desk.deskId));
    inspectTd.append(inspectBtn);

    tr.append(th, taskTd, commitTd, lampTd, actionTd, nextTd, inspectTd);
    tableBody.append(tr);
  }
}
