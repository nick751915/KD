const PASSCODE_STORAGE_KEY = 'stockledger_access_passcode';
export const AUTH_REQUIRED_EVENT = 'stockledger:auth-required';

export function getStoredPasscode(): string {
  try {
    return localStorage.getItem(PASSCODE_STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

export function setStoredPasscode(passcode: string): void {
  try {
    if (passcode) {
      localStorage.setItem(PASSCODE_STORAGE_KEY, passcode);
    } else {
      localStorage.removeItem(PASSCODE_STORAGE_KEY);
    }
  } catch {
    // ignore storage quota errors
  }
}

export async function apiFetch(
  input: string,
  init: RequestInit = {}
): Promise<Response> {
  const headers = new Headers(init.headers);
  const passcode = getStoredPasscode();
  if (passcode) {
    headers.set('x-access-passcode', passcode);
  }

  const res = await fetch(input, {
    ...init,
    headers,
  });

  if (res.status === 401 && typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(AUTH_REQUIRED_EVENT));
  }

  return res;
}
