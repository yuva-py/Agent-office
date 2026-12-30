import './styles.css';
import { createOfficeRoom } from './room/createOfficeGame';
import { FIXTURES, getFixtureById } from './state/fixtures';
import type { DeskId } from './state/types';
import { deriveOfficeView } from './state/view';
import {
  renderDetailPanel,
  renderStationButtons,
  renderTextView,
} from './ui/officePanel';

const fixtureSelect = document.getElementById(
  'fixture-select',
) as HTMLSelectElement;
const motionToggleBtn = document.getElementById(
  'motion-toggle',
) as HTMLButtonElement;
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

const reducedMotionQuery = window.matchMedia(
  '(prefers-reduced-motion: reduce)',
);

let currentFixtureId = FIXTURES[0]!.id;
let selectedDeskId: DeskId = 'builder';
let motionPausedByUser = reducedMotionQuery.matches;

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
let currentView = deriveOfficeView(getFixtureById(currentFixtureId));

const roomController = createOfficeRoom({
  parent: roomMountEl,
  initialView: currentView,
  initialSelectedDesk: selectedDeskId,
  reducedMotion: isMotionReduced(),
  onSelectDesk: (deskId) => {
    selectDesk(deskId, true);
  },
});

function renderAll(): void {
  const view = currentView;
  document.title = `${view.fixtureLabel} | Agent Office`;
  fixtureDescEl.textContent = view.fixtureDescription;

  if (view.stale) {
    refreshMetaEl.textContent = `Refresh failed · Last verified ${view.lastVerifiedUtc}`;
    refreshMetaEl.className = 'status-pill status-pill--stale';
    staleBannerEl.hidden = false;
    staleBannerEl.textContent = `Refresh failed — Last verified at ${view.lastVerifiedUtc}. Current state unknown. Queues are unavailable.`;
  } else {
    refreshMetaEl.textContent = `Local fixture · Verified ${view.lastVerifiedUtc}`;
    refreshMetaEl.className = 'status-pill status-pill--ok';
    staleBannerEl.hidden = true;
    staleBannerEl.textContent = '';
  }

  roomController.updateView(view);
  roomController.setSelectedDesk(selectedDeskId);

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

fixtureSelect.addEventListener('change', () => {
  currentFixtureId = fixtureSelect.value;
  currentView = deriveOfficeView(getFixtureById(currentFixtureId));
  renderAll();
  announce(
    `Loaded fixture ${currentView.fixtureLabel}. ${
      currentView.stale
        ? `Refresh failed. Last verified at ${currentView.lastVerifiedUtc}.`
        : `${currentView.readyToInspect.length} ready to inspect, ${currentView.decisionsNeeded.length} decisions needed.`
    }`,
  );
});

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
