import type { CodeFile, Condition, Exhibit, StoryStep } from './story';

/** Text only ever becomes text here. An agent wrote some of it, so it is never markup. */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  content: string | readonly (Node | string)[] = [],
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (typeof content === 'string') node.textContent = content;
  else node.append(...content);
  return node;
}

const hidden = (text: string) => {
  const node = el('span', undefined, text);
  node.setAttribute('aria-hidden', 'true');
  return node;
};
const spoken = (text: string) => el('span', 'visually-hidden', text);

const SIGNS = { same: '', added: '+', removed: '−', marked: '' };
const SPOKEN = { same: '', added: 'Added: ', removed: 'Removed: ', marked: 'Marked by the reviewer: ' };

function codeBlock({ path, lines }: CodeFile): HTMLElement {
  return el('div', 'code-file', [el('p', 'code-path', path), el('div', 'code-lines', lines.map(({ number, text, kind }) =>
    el('div', `code-line code-line--${kind}`, [
      hidden(number === null ? SIGNS[kind] : String(number)),
      spoken(SPOKEN[kind]),
      el('code', undefined, text),
    ]),
  ))]);
}

const CONDITION_SIGNS: Record<Condition['state'], [glyph: string, spoken: string]> = {
  yes: ['✓', 'Yes: '],
  waiting: ['…', 'Not yet: '],
  no: ['✕', 'No: '],
  old: ['!', 'Outdated: '],
};

/** What the step is about: the task, the code, or the conditions for a merge. */
export function renderExhibit(exhibit: Exhibit): HTMLElement {
  switch (exhibit.kind) {
    case 'goal':
      return el('div', 'exhibit goal-note', [
        el('p', 'goal-task', exhibit.task),
        el('p', undefined, [el('strong', undefined, 'Done when: '), exhibit.goal]),
      ]);
    case 'code': {
      const { files, checks, finding, tests } = exhibit;
      const parts: HTMLElement[] = [
        el('p', 'checks-passed', [hidden('✓'), ` ${checks}`]),
        ...files.map(codeBlock),
      ];
      if (finding) {
        parts.push(el('blockquote', 'finding', [
          el('p', 'finding-where', finding.where),
          el('p', undefined, finding.text),
        ]));
      }
      if (tests) {
        parts.push(el('details', 'more', [
          el('summary', undefined, 'Show the tests that passed'),
          codeBlock(tests),
        ]));
      }
      return el('div', 'exhibit', parts);
    }
    case 'conditions':
      return el('div', 'exhibit', [
        el('p', 'conditions-title', 'What must hold before a merge'),
        el('ul', 'conditions', exhibit.conditions.map(({ state, text, detail }) => {
          const [glyph, word] = CONDITION_SIGNS[state];
          return el('li', `condition condition--${state}`, [
            hidden(glyph),
            el('span', undefined, [spoken(word), text, ' ', el('span', 'condition-detail', detail)]),
          ]);
        })),
      ]);
  }
}

/** The recorded facts and the log entries of a step, for whoever wants to check it. */
export function renderEvidence({ facts, events }: StoryStep): (Node | string)[] {
  return [
    el('dl', 'evidence-facts', facts.flatMap(({ label, value, inferred }) => [
      el('dt', undefined, label),
      el('dd', undefined, [value, ...(inferred ? [el('em', 'inferred', 'worked out by this page')] : [])]),
    ])),
    el('p', 'evidence-title', 'Entries in the run’s log'),
    el('ul', 'evidence-log', events.map((event) => {
      const what =
        event.type === 'step-started' ? event.step.op
        : event.type === 'step-finished' ? event.op
        : event.type === 'outcome' ? event.outcome.status
        : event.type === 'resumed' ? event.command
        : '';
      return el('li', undefined, `${event.seq} · ${event.type.replace('-', ' ')}${what && `: ${what}`}`);
    })),
  ];
}

/** The same view that the room draws, as a table. Nothing in it can be pressed. */
export function renderRoomText({ view }: StoryStep): (Node | string)[] {
  const head = ['Place', 'Says', 'Tests'].map((text) => {
    const th = el('th', undefined, text);
    th.scope = 'col';
    return th;
  });
  const rows = view.desks.map((desk) => {
    const th = el('th', undefined, desk.label);
    th.scope = 'row';
    const folder = view.handoff?.at === desk.deskId ? ` Has the folder ${view.handoff.label}.` : '';
    return el('tr', undefined, [
      th,
      el('td', undefined, `${desk.roomBubble}${folder}` || '—'),
      el('td', undefined, desk.lampLabel ?? '—'),
    ]);
  });
  const { readyToInspect, decisionsNeeded, waitingForAstra } = view;
  return [
    el('div', 'table-wrap', [
      el('table', 'office-table', [el('thead', undefined, [el('tr', undefined, head)]), el('tbody', undefined, rows)]),
    ]),
    el('p', 'muted', `At this step: ${readyToInspect.length} ready to inspect, ${decisionsNeeded.length} other decisions for you, ${waitingForAstra.length} waiting for the reviewer.`),
  ];
}
