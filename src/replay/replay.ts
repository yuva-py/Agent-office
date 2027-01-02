import { createOfficeRoom } from '../room/createOfficeGame';
import type { OfficeRoomController } from '../room/createOfficeGame';
import { el, renderEvidence, renderExhibit, renderRoomText } from './exhibit';
import { player, START } from './player';
import type { PlayerAction } from './player';
import { readRecording } from './recording';
import { DESK_OF, NAMES, storySteps } from './story';
import type { StepId, StoryStep } from './story';
import './replay.css';

export interface ReplayController {
  setReducedMotion: (reduced: boolean) => void;
  destroy: () => void;
}

/** Long enough to read the step and to watch the folder arrive. */
const SECONDS: Record<StepId, number> = {
  task: 7, built: 9, review: 7, rejected: 11, fixed: 10, approved: 8, published: 8, 'was-ready': 8, outdated: 0,
};

function button(className: string, label: string, press: () => void): HTMLButtonElement {
  const node = el('button', className, label);
  node.type = 'button';
  node.addEventListener('click', () => {
    // Stays focusable while it has nothing to do
    if (node.getAttribute('aria-disabled') !== 'true') press();
  });
  return node;
}

/** Whoever acts next is framed in the room, and the reviewer reviews at the table. */
function placeOf({ nextActor, view }: StoryStep): string {
  if (view.handoff?.at === 'meeting-table') return 'meeting-table';
  return nextActor ? DESK_OF[nextActor] : '';
}

/** Plays the recording in the given element. It reads nothing but that recording. */
export function mountReplay(
  root: HTMLElement,
  data: unknown,
  options: { reducedMotion: boolean },
): ReplayController {
  root.replaceChildren();
  root.classList.add('replay');
  root.append(
    el('p', 'simulated-strip', [
      el('strong', undefined, 'SIMULATED'),
      el('span', undefined, 'Fake agents and a made-up repository, recorded from the real runner.'),
    ]),
  );

  const read = readRecording(data);
  if (!read.ok) {
    root.append(
      el('div', 'replay-refused', [
        el('h2', undefined, 'This replay can’t be shown'),
        el('p', undefined, read.problem),
        el('p', 'muted', 'Only the recording that belongs to this version of the office is played.'),
      ]),
    );
    return { setReducedMotion() {}, destroy: () => root.replaceChildren() };
  }

  const steps = storySteps(read.recording);
  let state = START;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const go = (action: PlayerAction) => {
    const before = state.index;
    state = player(state, action);
    clearTimeout(timer);
    if (state.playing) timer = setTimeout(() => go('advance'), SECONDS[steps[state.index]!.id] * 1000);
    render(before !== state.index);
  };

  const roomEl = el('div', 'phaser-root');
  roomEl.setAttribute('role', 'img');
  const corner = el('p', 'room-corner');
  const back = button('player-button', 'Back', () => go('back'));
  const play = button('player-button player-button--main', 'Play', () => go(state.playing ? 'pause' : 'play'));
  const next = button('player-button', 'Next', () => go('next'));
  const restart = button('player-button', 'Restart', () => go('restart'));
  const controls = el('div', 'player-controls', [back, play, next, restart]);
  controls.setAttribute('role', 'group');
  controls.setAttribute('aria-label', 'Replay controls');

  const railButtons = steps.map(({ id, label }, i) => {
    const node = button(`rail-step rail-step--${id}`, label, () => go(i));
    node.style.setProperty('--seconds', `${SECONDS[id]}s`);
    return node;
  });
  const rail = el('ol', 'rail', railButtons.map((node) => el('li', undefined, [node])));
  rail.setAttribute('aria-label', 'Steps of the replay');
  for (const group of [controls, rail] as HTMLElement[]) {
    group.addEventListener('keydown', (event) => {
      if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
      event.preventDefault();
      go(event.key === 'ArrowRight' ? 'next' : 'back');
      if (group === rail) railButtons[state.index]?.focus();
    });
  }

  const count = el('p', 'step-count');
  const title = el('h3', 'step-title');
  const text = el('p', 'step-text');
  const exhibit = el('div', 'step-exhibit');
  const nextFace = el('span', 'next-face');
  const nextText = el('p', 'next-text');
  const evidence = el('div');
  const roomText = el('div');
  const spoken = el('p', 'visually-hidden');
  spoken.setAttribute('aria-live', 'polite');
  spoken.setAttribute('aria-atomic', 'true');
  const story = el('article', 'step-card', [
    count, title, text, exhibit,
    el('div', 'next-up', [
      el('p', 'next-label', ['Who acts next ', el('em', 'inferred', 'worked out by this page')]),
      el('div', 'next-line', [nextFace, nextText]),
    ]),
    el('details', 'more', [el('summary', undefined, 'Evidence for this step'), evidence]),
    el('details', 'more', [el('summary', undefined, 'The room as text'), roomText]),
  ]);

  root.append(
    el('header', 'replay-header', [
      el('h2', 'replay-headline', 'The tests passed. The reviewer still said no.'),
      el('p', 'replay-intro', 'One AI agent writes code, another reviews it, and you keep the last word. Follow one change from the first idea to the merge decision.'),
    ]),
    el('div', 'replay-stage', [
      el('div', 'replay-left', [el('div', 'canvas-frame', [roomEl, corner]), controls, rail]),
      story,
    ]),
    spoken,
  );

  let room: OfficeRoomController | null = null;

  function render(moved: boolean): void {
    const step: StoryStep = steps[state.index]!;
    const atEnd = state.index === steps.length - 1;
    const place = `Step ${state.index + 1} of ${steps.length}`;

    root.dataset.step = step.id;
    root.dataset.playing = String(state.playing);
    play.textContent = state.playing ? 'Pause' : atEnd ? 'Watch again' : state.index > 0 ? 'Continue' : 'Play';
    back.setAttribute('aria-disabled', String(state.index === 0));
    next.setAttribute('aria-disabled', String(atEnd));
    railButtons.forEach((node, i) => {
      node.dataset.state = i < state.index ? 'done' : i === state.index ? 'current' : 'ahead';
      if (i === state.index) node.setAttribute('aria-current', 'step');
      else node.removeAttribute('aria-current');
    });
    if (!moved) return;

    corner.textContent = `SIMULATED · ${place}`;
    count.textContent = atEnd ? `${place} · End of the recording` : place;
    title.textContent = step.title;
    text.textContent = step.text;
    exhibit.replaceChildren(renderExhibit(step.exhibit));
    nextFace.textContent = step.nextActor ? NAMES[step.nextActor] : 'Nobody';
    nextFace.dataset.actor = step.nextActor ?? 'nobody';
    nextText.textContent = step.nextAction;
    evidence.replaceChildren(...renderEvidence(step));
    roomText.replaceChildren(...renderRoomText(step));
    roomEl.setAttribute('aria-label', `The pixel office at this step. ${step.view.desks.filter((desk) => desk.roomBubble).map((desk) => `${desk.label}: ${desk.roomBubble}`).join('. ')}.`);
    spoken.textContent = `${place}. ${step.title}. ${step.text} Next: ${step.nextAction}`;
    // Starts the entrance of the new step again
    story.classList.remove('step-card--enter');
    void story.offsetWidth;
    story.classList.add('step-card--enter');
    room?.updateView(step.view);
    room?.setSelectedDesk(placeOf(step));
  }

  render(true);
  spoken.textContent = '';
  room = createOfficeRoom({
    parent: roomEl,
    initialView: steps[0]!.view,
    initialSelectedDesk: 'builder',
    reducedMotion: options.reducedMotion,
  });

  return {
    setReducedMotion: (reduced) => room?.setReducedMotion(reduced),
    destroy() {
      clearTimeout(timer);
      room?.destroy();
      root.replaceChildren();
    },
  };
}
