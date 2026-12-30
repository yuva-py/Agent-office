import { describe, expect, it } from 'vitest';
import { deriveAuthView } from './auth';

const NOW = Date.parse('2026-12-30T10:00:00Z');

describe('deriveAuthView', () => {
  it('lets a session in until the exact moment it ends', () => {
    const session = { login: 'mira', expiresAt: NOW };
    expect(deriveAuthView(session, NOW - 1).canEnter).toBe(true);
    expect(deriveAuthView(session, NOW).canEnter).toBe(false);
    expect(deriveAuthView(session, NOW).message).toMatch(/session has ended/);
  });

  it('stays locked when the expiry is not a number', () => {
    const broken = { login: 'mira', expiresAt: undefined as unknown as number };
    expect(deriveAuthView(broken, NOW).canEnter).toBe(false);
  });
});
