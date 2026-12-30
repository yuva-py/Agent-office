import { afterEach, describe, expect, it, vi } from 'vitest';
import { startGate } from './gate';

const session = { login: 'mira', expiresAt: Date.now() + 60_000 };
const channels: BroadcastChannel[] = [];

/** One browser window: its own page, sharing only the broadcast channel. */
async function openWindow(
  answers: {
    session?: () => Promise<Response>;
    logout?: () => Promise<Response>;
  } = {},
) {
  const elements = new Map<string, HTMLElement>();
  const element = (id: string) => {
    if (!elements.has(id)) {
      const hidden = ['sign-in', 'office', 'office-controls'].includes(id);
      const el = Object.assign(new EventTarget(), { hidden, textContent: '' });
      elements.set(id, el as unknown as HTMLElement);
    }
    return elements.get(id)!;
  };
  const visibilityChanges = vi.fn();
  const page = Object.assign(new EventTarget(), {
    getElementById: element,
    visibilityState: 'visible',
  });
  page.addEventListener('visibilitychange', visibilityChanges);
  const reload = vi.fn();
  const win = {
    document: page,
    history: { replaceState: vi.fn() },
    location: { href: 'https://office.example/', hash: '', reload },
    setTimeout: vi.fn(),
    fetch: (url: string) =>
      url === '/auth/logout'
        ? (answers.logout?.() ?? Promise.resolve(Response.json({ ok: true })))
        : (answers.session?.() ?? Promise.resolve(Response.json(session))),
    BroadcastChannel: class extends BroadcastChannel {
      constructor(name: string) {
        super(name);
        channels.push(this);
      }
    },
  };
  const loadOffice = vi.fn(async () => {});
  const started = startGate(win as never, loadOffice);
  if (!answers.session) await started;
  return {
    started,
    reload,
    loadOffice,
    visibilityChanges,
    isOpen: () => !element('office').hidden && !element('office-controls').hidden,
    text: (id: string) => element(id).textContent,
    signOut: () => element('sign-out').dispatchEvent(new Event('click')),
  };
}

/** Long enough for a broadcast that should not have happened to arrive. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

afterEach(() => {
  for (const channel of channels.splice(0)) channel.close();
});

describe('two windows visible at the same time', () => {
  it('locks both when one signs out, with no visibility change', async () => {
    const first = await openWindow();
    const second = await openWindow();
    expect([first.isOpen(), second.isOpen()]).toEqual([true, true]);

    first.signOut();
    await vi.waitFor(() => expect(second.reload).toHaveBeenCalledTimes(1));
    expect([first.isOpen(), second.isOpen()]).toEqual([false, false]);
    expect(first.reload).toHaveBeenCalledTimes(1);
    expect(second.visibilityChanges).not.toHaveBeenCalled();
  });

  it('locks both when GitHub could not cancel the token', async () => {
    const first = await openWindow({
      logout: async () => new Response('{}', { status: 502 }),
    });
    const second = await openWindow();
    first.signOut();
    await vi.waitFor(() => expect(second.isOpen()).toBe(false));
    expect(first.isOpen()).toBe(false);
  });

  it('leaves both open when the sign-out failed', async () => {
    const first = await openWindow({
      logout: () => Promise.reject(new TypeError('offline')),
    });
    const second = await openWindow();
    first.signOut();
    await settle();
    expect([first.isOpen(), second.isOpen()]).toEqual([true, true]);
    expect(first.text('signed-in-as')).toMatch(/Sign-out failed/);
  });

  it('reaches a window that is still reading its session', async () => {
    const first = await openWindow();
    let answer = (_response: Response) => {};
    const second = await openWindow({
      session: () => new Promise((resolve) => (answer = resolve)),
    });
    first.signOut();
    await vi.waitFor(() => expect(second.reload).toHaveBeenCalledTimes(1));
    // The old answer still says "signed in", but it arrives too late
    answer(Response.json(session));
    await second.started;
    expect(second.isOpen()).toBe(false);
    expect(second.loadOffice).not.toHaveBeenCalled();
  });

  it('does not reload a window that is already locked', async () => {
    const first = await openWindow();
    const second = await openWindow({ session: async () => Response.json(null) });
    await second.started;
    first.signOut();
    await settle();
    expect(second.reload).not.toHaveBeenCalled();
    expect(second.text('gate-message')).toMatch(/Sign in with GitHub/);
  });
});
