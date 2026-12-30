import './styles.css';
import { readSession, resolveSession, signOut } from './source/session';
import { deriveAuthView } from './state/auth';

const gateEl = document.getElementById('gate') as HTMLElement;
const gateMessageEl = document.getElementById('gate-message') as HTMLElement;
const signInEl = document.getElementById('sign-in') as HTMLElement;
const officeEl = document.getElementById('office') as HTMLElement;
const controlsEl = document.getElementById('office-controls') as HTMLElement;
const signedInAsEl = document.getElementById('signed-in-as') as HTMLElement;
const signOutBtn = document.getElementById('sign-out') as HTMLButtonElement;

// Carries one fact across the reload that locks the office
const TOKEN_LEFT_HASH = '#token-not-cancelled';
const TOKEN_LEFT_NOTE =
  'You are signed out here, but GitHub did not confirm that it cancelled the sign-in. It ends by itself within 8 hours.';

/** A reload throws the room and everything it read out of memory. */
function lock(hash = ''): void {
  history.replaceState(null, '', `/${hash}`);
  location.reload();
}

function lockWhenSessionEnds(expiresAt: number): void {
  window.setTimeout(lock, Math.max(0, expiresAt - Date.now()));
  // Timers sleep with the computer, and another tab may have signed out
  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState !== 'visible') return;
    if (Date.now() >= expiresAt) return lock();
    if ((await readSession()) === null) lock();
  });
}

signOutBtn.addEventListener('click', async () => {
  signOutBtn.disabled = true;
  const result = await signOut();
  if (result === 'still-signed-in') {
    signOutBtn.disabled = false;
    signedInAsEl.textContent = 'Sign-out failed. Please try again.';
    return;
  }
  lock(result === 'token-still-valid' ? TOKEN_LEFT_HASH : '');
});

async function start(): Promise<void> {
  const tokenLeft = location.hash === TOKEN_LEFT_HASH;
  const result = await resolveSession(new URL(location.href), () =>
    history.replaceState(null, '', '/'),
  );
  const view = deriveAuthView(result, Date.now());
  if (!view.canEnter || !result || 'error' in result) {
    gateMessageEl.textContent = tokenLeft ? TOKEN_LEFT_NOTE : view.message;
    signInEl.hidden = false;
    return;
  }

  signedInAsEl.textContent = view.message;
  gateEl.hidden = true;
  controlsEl.hidden = false;
  officeEl.hidden = false;
  lockWhenSessionEnds(result.expiresAt);
  // The room measures its frame as it starts, so it loads once that is visible
  await import('./office');
}

void start();
