import configFile from '../office.config.json';
import recording from './replay/demo.json';
import { mountReplay } from './replay/replay';
import type { ReplayController } from './replay/replay';
import { createOfficeRoom } from './room/createOfficeGame';
import { createLive } from './source/live';
import { createRepoSource } from './source/repositories';
import { readOfficeConfig } from './state/checks';
import { FIXTURES, getFixtureById } from './state/fixtures';
import type { DeskId, OfficeState } from './state/types';
import { deriveOfficeView, formatUtcTime } from './state/view';
import {
  renderDetailPanel,
  renderStationButtons,
  renderTextView,
} from './ui/officePanel';
import { mountRepoPicker } from './ui/repoPicker';

// Held from the start, so an answer that arrives late still finds this page
const { document, window } = globalThis;

const fixtureSelect = document.getElementById(
  'fixture-select',
) as HTMLSelectElement;
const motionToggleBtn = document.getElementById(
  'motion-toggle',
) as HTMLButtonElement;
const refreshBtn = document.getElementById(
  'refresh-button',
) as HTMLButtonElement;
const rateLimitNoteEl = document.getElementById(
  'rate-limit-note',
) as HTMLElement;
const refreshMetaEl = document.getElementById('refresh-meta') as HTMLElement;
const staleBannerEl = document.getElementById('stale-banner') as HTMLElement;
const fixtureDescEl = document.getElementById(
  'fixture-description',
) as HTMLElement;
const stationBarEl = document.getElementById('station-bar') as HTMLElement;
const roomMountEl = document.getElementById('phaser-root') as HTMLElement;
const detailPanelEl = document.getElementById('detail-panel') as HTMLElement;
const queuesSummaryEl = document.getElementById(
  'queues-summary',
) as HTMLElement;
const textTableBodyEl = document.getElementById(
  'text-view-body',
) as HTMLElement;
const liveAnnouncerEl = document.getElementById(
  'live-announcer',
) as HTMLElement;

// Populate fixture selector dropdown
for (const fixture of FIXTURES) {
  const option = document.createElement('option');
  option.value = fixture.id;
  option.textContent = fixture.label;
  fixtureSelect.append(option);
}

// The repository chosen in the picker, read through the Worker when asked
const LIVE_ID = 'live';
const officeConfig = readOfficeConfig(configFile);
const live = createLive(officeConfig);
const liveOption = document.createElement('option');
liveOption.value = LIVE_ID;
liveOption.textContent = live.current().label;
fixtureSelect.append(liveOption);

// A recorded run. It is no office state, so it takes the whole page while it is open
const REPLAY_ID = 'replay';
const replayOption = document.createElement('option');
replayOption.value = REPLAY_ID;
replayOption.textContent = 'Simulated replay: a review from start to end';
fixtureSelect.append(replayOption);
const officeEl = document.getElementById('office') as HTMLElement;
const replayEl = document.getElementById('replay') as HTMLElement;
const replayOpenBtn = document.getElementById('replay-open') as HTMLButtonElement;
const replayCloseBtn = document.getElementById('replay-close') as HTMLButtonElement;
let replay: ReplayController | null = null;

const reducedMotionQuery = window.matchMedia(
  '(prefers-reduced-motion: reduce)',
);

let currentFixtureId = FIXTURES[0]!.id;
let selectedDeskId: DeskId = 'builder';
let motionPausedByUser = reducedMotionQuery.matches;

function isLive(): boolean {
  return currentFixtureId === LIVE_ID;
}

function currentState(): OfficeState {
  return isLive() ? live.current() : getFixtureById(currentFixtureId);
}

function isMotionReduced(): boolean {
  return reducedMotionQuery.matches || motionPausedByUser;
}

function updateMotionButton(): void {
  const reduced = isMotionReduced();
  // Label changes between Pause and Play — do not also set aria-pressed
  motionToggleBtn.textContent = reduced
    ? 'Play room motion'
    : 'Pause room motion';
  document.documentElement.dataset.motion = reduced ? 'reduced' : 'active';
}

function announce(message: string): void {
  liveAnnouncerEl.textContent = '';
  window.setTimeout(() => {
    liveAnnouncerEl.textContent = message;
  }, 40);
}

// Single derived state object feeding BOTH the Phaser room and the accessible HTML text view
let currentView = deriveOfficeView(currentState());

const roomController = createOfficeRoom({
  parent: roomMountEl,
  initialView: currentView,
  initialSelectedDesk: selectedDeskId,
  reducedMotion: isMotionReduced(),
  onSelectDesk: (deskId) => {
    selectDesk(deskId, true);
  },
});

function renderLiveControls(): void {
  refreshBtn.hidden = !isLive() || !live.hasRepository();
  rateLimitNoteEl.hidden = refreshBtn.hidden;
  // aria-disabled keeps keyboard focus on the button while a refresh runs
  refreshBtn.setAttribute('aria-disabled', String(live.isRefreshing()));
  refreshBtn.textContent = live.isRefreshing() ? 'Refreshing…' : 'Refresh';
  const limit = live.rateLimit();
  rateLimitNoteEl.textContent = limit
    ? `GitHub rate limit: ${limit.remaining} of ${limit.limit} requests left, resets ${formatUtcTime(limit.resetAt)}. A refresh can use over a hundred.`
    : 'GitHub normally allows you 5,000 requests an hour. A refresh can use over a hundred.';
}

function renderStatus(): void {
  const view = currentView;
  const loadingFirst =
    isLive() && live.isRefreshing() && !view.lastVerifiedIso;
  const nothingChosen = isLive() && !live.hasRepository();
  staleBannerEl.hidden = !view.stale || loadingFirst || nothingChosen;
  staleBannerEl.textContent = '';
  if (nothingChosen) {
    refreshMetaEl.textContent = 'No repository chosen';
    refreshMetaEl.className = 'status-pill';
  } else if (loadingFirst) {
    refreshMetaEl.textContent = 'Reading GitHub…';
    refreshMetaEl.className = 'status-pill';
  } else if (view.stale) {
    refreshMetaEl.textContent = `Refresh failed · Last verified ${view.lastVerifiedUtc}`;
    refreshMetaEl.className = 'status-pill status-pill--stale';
    staleBannerEl.textContent = `Refresh failed — ${view.staleNotice} Queues are unavailable. ${view.refreshError}`;
  } else {
    refreshMetaEl.textContent = `${isLive() ? 'Live' : 'Local fixture'} · Verified ${view.lastVerifiedUtc}`;
    refreshMetaEl.className = 'status-pill status-pill--ok';
  }
}

function renderAll(): void {
  const view = currentView;
  document.title = `${view.fixtureLabel} | Agent Office`;
  const flagged = view.flaggedTasks
    .map(({ taskId, reason }) => ` Flagged ${taskId}: ${reason}.`)
    .join('');
  fixtureDescEl.textContent = view.fixtureDescription + flagged;

  renderLiveControls();
  renderStatus();

  // The selected person may not be on this team
  const selectedDesk = view.desksById[selectedDeskId] ?? view.desks[0]!;
  renderStationButtons(stationBarEl, view, selectedDesk.deskId, (deskId) =>
    selectDesk(deskId, true),
  );

  renderDetailPanel(detailPanelEl, view, selectedDesk, (deskId) =>
    selectDesk(deskId, true),
  );
  renderTextView(
    queuesSummaryEl,
    textTableBodyEl,
    view,
    selectedDesk.deskId,
    (deskId) => selectDesk(deskId, true),
  );

  // The room comes last so the HTML view never depends on the canvas
  roomController.updateView(view);
  roomController.setSelectedDesk(selectedDesk.deskId);
}

function selectDesk(deskId: DeskId, shouldAnnounce: boolean): void {
  selectedDeskId = deskId;
  renderAll();
  if (shouldAnnounce) {
    const desk = currentView.desksById[deskId];
    if (desk) {
      announce(
        `${desk.label} selected. ${desk.nextAction} Next actor: ${desk.nextPerson}.`,
      );
    }
  }
}

function showCurrentState(): void {
  currentView = deriveOfficeView(currentState());
  renderAll();
}

function announceState(verb: string): void {
  if (isLive() && !live.hasRepository()) {
    announce(currentView.refreshError ?? '');
    return;
  }
  announce(
    `${verb} ${currentView.fixtureLabel}. ${
      currentView.stale
        ? `Refresh failed. ${currentView.staleNotice}`
        : `${currentView.readyToInspect.length} ready to inspect, ${currentView.decisionsNeeded.length} decisions needed.`
    }`,
  );
}

async function refreshLive(): Promise<void> {
  if (!live.hasRepository() || live.isRefreshing()) return;
  const refreshed = live.refresh();
  showCurrentState();
  announce('Reading GitHub.');
  // The viewer may have switched to a fixture or to another repository
  if ((await refreshed) && isLive()) {
    showCurrentState();
    announceState('Refreshed');
  }
}

function openLive(): void {
  if (live.hasRepository() && !live.wasRequested()) {
    void refreshLive();
    return;
  }
  showCurrentState();
  if (!live.isRefreshing()) announceState('Loaded');
}

function chooseRepository(fullName: string | null): void {
  if (!live.choose(fullName)) return;
  liveOption.textContent = live.current().label;
  if (isLive()) openLive();
}

/** What was shown before the replay, for the way back. */
let beforeReplay = currentFixtureId;

function openReplay(): void {
  if (replay) return;
  beforeReplay = currentFixtureId;
  // Nothing may be read while a recording plays. Live starts again on the way back
  live.cancel();
  currentFixtureId = fixtureSelect.value = REPLAY_ID;
  officeEl.dataset.showing = 'replay';
  document.title = 'Simulated replay | Agent Office';
  fixtureDescEl.textContent = 'A recorded run with fake agents. Nothing here is live.';
  refreshBtn.hidden = true;
  rateLimitNoteEl.hidden = true;
  refreshMetaEl.textContent = 'Simulated replay';
  refreshMetaEl.className = 'status-pill';
  replay = mountReplay(replayEl, recording, { reducedMotion: isMotionReduced() });
  announce('Simulated replay opened. It is paused at step 1 of 9.');
}

function showSelected(): void {
  if (fixtureSelect.value === REPLAY_ID) {
    openReplay();
    return;
  }
  if (replay) {
    replay.destroy();
    replay = null;
    delete officeEl.dataset.showing;
  }
  currentFixtureId = fixtureSelect.value;
  if (isLive()) {
    openLive();
    return;
  }
  showCurrentState();
  announceState('Loaded');
}

fixtureSelect.addEventListener('change', showSelected);

replayOpenBtn.addEventListener('click', () => {
  openReplay();
  replayCloseBtn.focus();
});

replayCloseBtn.addEventListener('click', () => {
  fixtureSelect.value = beforeReplay;
  showSelected();
  replayOpenBtn.focus();
});

refreshBtn.addEventListener('click', () => void refreshLive());

motionToggleBtn.addEventListener('click', () => {
  motionPausedByUser = !isMotionReduced();
  const reduced = isMotionReduced();
  updateMotionButton();
  roomController.setReducedMotion(reduced);
  replay?.setReducedMotion(reduced);
  announce(reduced ? 'Room motion paused.' : 'Room motion playing.');
});

reducedMotionQuery.addEventListener('change', (event) => {
  motionPausedByUser = event.matches;
  const reduced = isMotionReduced();
  updateMotionButton();
  roomController.setReducedMotion(reduced);
  replay?.setReducedMotion(reduced);
});

updateMotionButton();
renderAll();

mountRepoPicker(document, (show) =>
  createRepoSource(officeConfig.appSlug, (view) => {
    show(view);
    // Null means the list is being checked, so the choice is still open
    if (view) chooseRepository(view.selected);
  }),
);
