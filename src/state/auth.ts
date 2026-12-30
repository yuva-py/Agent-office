export type AuthResult =
  | { login: string; expiresAt: number }
  | { error: 'cancelled' | 'failed' }
  | null;

export interface AuthView {
  status: 'signed-in' | 'signed-out';
  login: string | null;
  canEnter: boolean;
  message: string;
}

function signedOut(message: string): AuthView {
  return { status: 'signed-out', login: null, canEnter: false, message };
}

export function deriveAuthView(result: AuthResult, nowMs: number): AuthView {
  if (!result) return signedOut('Sign in with GitHub to enter the office.');
  if ('error' in result) {
    return signedOut(
      result.error === 'cancelled'
        ? 'Sign-in was cancelled. The office stays locked until you sign in.'
        : 'Sign-in failed. Please try again.',
    );
  }
  if (!(nowMs < result.expiresAt)) {
    return signedOut('Your session has ended. Sign in again to enter.');
  }
  return {
    status: 'signed-in',
    login: result.login,
    canEnter: true,
    message: `Signed in as ${result.login}`,
  };
}
