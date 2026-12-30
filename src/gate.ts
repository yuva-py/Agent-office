import { readSession, resolveSession, signOut } from './source/session';
import { deriveAuthView } from './state/auth';

const CHANNEL = 'agent-office-session';
const SIGNED_OUT = 'signed-out';

// Carries one fact across the reload that locks the office
const TOKEN_LEFT_HASH = '#token-not-cancelled';
const TOKEN_LEFT_NOTE =
  'You are signed out here, but GitHub did not confirm that it cancelled the sign-in. It ends by itself within 8 hours.';

/** Keeps the office closed until sign-in, and closes it again afterwards. */
export async function startGate(
  win: Window & typeof globalThis,
  loadOffice: () => Promise<unknown>,
): Promise<void> {
  const { document, history, location } = win;
  const doFetch: typeof fetch = (...args) => win.fetch(...args);
  const byId = (id: string) => document.getElementById(id) as HTMLElement;
  const gateEl = byId('gate');
  const gateMessageEl = byId('gate-message');
  const signInEl = byId('sign-in');
  const officeEl = byId('office');
  const controlsEl = byId('office-controls');
  const signedInAsEl = byId('signed-in-as');
  const signOutBtn = byId('sign-out') as HTMLButtonElement;

  let staysLocked = false;
  let locking = false;

  function lock(hash = ''): void {
    locking = true;
    // Hidden first: the reload may be slow, or fail without a network
    officeEl.hidden = true;
    controlsEl.hidden = true;
    gateEl.hidden = false;
    gateMessageEl.textContent = 'Locking the office…';
    history.replaceState(null, '', `/${hash}`);
    // The reload throws the room and everything it read out of memory
    location.reload();
  }

  // Every open window listens from the start, so a sign-out in one also
  // reaches a window that is still reading its session
  const windows = new win.BroadcastChannel(CHANNEL);
  windows.addEventListener('message', (event) => {
    if (event.data === SIGNED_OUT && !staysLocked) lock();
  });

  signOutBtn.addEventListener('click', async () => {
    signOutBtn.disabled = true;
    const result = await signOut(doFetch);
    if (result === 'still-signed-in') {
      signOutBtn.disabled = false;
      signedInAsEl.textContent = 'Sign-out failed. Please try again.';
      return;
    }
    windows.postMessage(SIGNED_OUT);
    lock(result === 'token-still-valid' ? TOKEN_LEFT_HASH : '');
  });

  const tokenLeft = location.hash === TOKEN_LEFT_HASH;
  const result = await resolveSession(
    new URL(location.href),
    () => history.replaceState(null, '', '/'),
    doFetch,
  );
  // The answer may be older than the sign-out that is closing this window
  if (locking) return;
  const view = deriveAuthView(result, Date.now());
  if (!view.canEnter || !result || 'error' in result) {
    staysLocked = true;
    gateMessageEl.textContent = tokenLeft ? TOKEN_LEFT_NOTE : view.message;
    signInEl.hidden = false;
    return;
  }

  const { expiresAt } = result;
  win.setTimeout(lock, Math.max(0, expiresAt - Date.now()));
  // Timers sleep with the computer, and the cookie can go without a sign-out
  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState !== 'visible') return;
    if (Date.now() >= expiresAt) return lock();
    if ((await readSession(doFetch)) === null) lock();
  });

  signedInAsEl.textContent = view.message;
  gateEl.hidden = true;
  controlsEl.hidden = false;
  officeEl.hidden = false;
  // The room measures its frame as it starts, so it loads once that is visible
  await loadOffice();
}
