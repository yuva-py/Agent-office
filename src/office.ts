import officeConfig from '../office.config.json';
import { createOfficeRoom } from './room/createOfficeGame';
import { createGitHubSource } from './source/github';
import { createRepoSource } from './source/repositories';
import { FIXTURES, getFixtureById } from './state/fixtures';
import type { DeskId, OfficeState } from './state/types';
import { deriveOfficeView, formatUtcTime } from './state/view';
import {
  renderDetailPanel,
  renderStationButtons,
  renderTextView,
} from './ui/officePanel';
import { mountRepoPicker } from './ui/repoPicker';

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

// One public repository, read without a token and only when asked
const LIVE_ID = 'live';
const liveSource = createGitHubSource(officeConfig);
const liveOption = document.createElement('option');
liveOption.value = LIVE_ID;
liveOption.textContent = liveSource.current().label;
fixtureSelect.append(liveOption);

const reducedMotionQuery = window.matchMedia(
  '(prefers-reduced-motion: reduce)',
);

let currentFixtureId = FIXTURES[0]!.id;
let selectedDeskId: DeskId = 'builder';
let liveRefreshing = false;
let liveRequested = false;
let motionPausedByUser = reducedMotionQuery.matches;

function isLive(): boolean {
  return currentFixtureId === LIVE_ID;
}

function currentState(): OfficeState {
  return isLive() ? liveSource.current() : getFixtureById(currentFixtureId);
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
  refreshBtn.hidden = !isLive();
  rateLimitNoteEl.hidden = !isLive();
  // aria-disabled keeps keyboard focus on the button while a refresh runs
  refreshBtn.setAttribute('aria-disabled', String(liveRefreshing));
  refreshBtn.textContent = liveRefreshing ? 'Refreshing…' : 'Refresh';
  const limit = liveSource.rateLimit();
  rateLimitNoteEl.textContent = limit
    ? `GitHub rate limit: ${limit.remaining} of ${limit.limit} requests left, resets ${formatUtcTime(limit.resetAt)}. One refresh uses several.`
    : 'GitHub allows 60 requests an hour without a token. One refresh uses several.';
}

function renderStatus(): void {
  const view = currentView;
  const loadingFirst = isLive() && liveRefreshing && !view.lastVerifiedIso;
  staleBannerEl.hidden = !view.stale || loadingFirst;
  staleBannerEl.textContent = '';
  if (loadingFirst) {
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

  renderStationButtons(stationBarEl, view, selectedDeskId, (deskId) =>
    selectDesk(deskId, true),
  );

  const selectedDesk = view.desksById[selectedDeskId] ?? view.desks[0]!;
  renderDetailPanel(detailPanelEl, view, selectedDesk, (deskId) =>
    selectDesk(deskId, true),
  );
  renderTextView(
    queuesSummaryEl,
    textTableBodyEl,
    view,
    selectedDeskId,
    (deskId) => selectDesk(deskId, true),
  );

  // The room comes last so the HTML view never depends on the canvas
  roomController.updateView(view);
  roomController.setSelectedDesk(selectedDeskId);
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
  announce(
    `${verb} ${currentView.fixtureLabel}. ${
      currentView.stale
        ? `Refresh failed. ${currentView.staleNotice}`
        : `${currentView.readyToInspect.length} ready to inspect, ${currentView.decisionsNeeded.length} decisions needed.`
    }`,
  );
}

async function refreshLive(): Promise<void> {
  if (liveRefreshing) return;
  liveRequested = true;
  liveRefreshing = true;
  showCurrentState();
  announce('Reading GitHub.');
  await liveSource.refresh();
  liveRefreshing = false;
  // The viewer may have switched to a fixture while GitHub was answering
  if (isLive()) {
    showCurrentState();
    announceState('Refreshed');
  }
}

fixtureSelect.addEventListener('change', () => {
  currentFixtureId = fixtureSelect.value;
  if (isLive() && !liveRequested) {
    void refreshLive();
    return;
  }
  showCurrentState();
  if (!(isLive() && liveRefreshing)) announceState('Loaded');
});

refreshBtn.addEventListener('click', () => void refreshLive());

motionToggleBtn.addEventListener('click', () => {
  motionPausedByUser = !isMotionReduced();
  const reduced = isMotionReduced();
  updateMotionButton();
  roomController.setReducedMotion(reduced);
  announce(reduced ? 'Room motion paused.' : 'Room motion playing.');
});

reducedMotionQuery.addEventListener('change', (event) => {
  motionPausedByUser = event.matches;
  const reduced = isMotionReduced();
  updateMotionButton();
  roomController.setReducedMotion(reduced);
});

updateMotionButton();
renderAll();

mountRepoPicker(document, (show) =>
  createRepoSource(officeConfig.appSlug, show),
);
