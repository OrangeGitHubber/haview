import { at } from './base';
import { signal } from '@preact/signals';
import { currentProfileName } from './profiles';

/**
 * One PIN for every change from this screen: firewall blocks and settings
 * (server/pin.mjs checks it). This screen only holds the short-lived unlock
 * token the server hands out, in memory, never the PIN.
 */

export interface PinInfo {
  /** a PIN is in force */
  required: boolean;
  /** where it comes from: 'env' can't be changed from haview */
  source: 'env' | 'file' | 'default' | 'none';
  /** this login may set, change or remove it */
  canChange: boolean;
}

/** null until the first /config/pin answer */
export const pinInfo = signal<PinInfo | null>(null);
/** when this screen's unlock runs out (ms; 0 = locked) */
export const unlockUntil = signal(0);
/** a PIN prompt waiting on screen: why, and what to do with the answer */
export const pinPrompt = signal<{ reason: string; done: (ok: boolean) => void } | null>(null);

/** same as the server's UNLOCK_MS: every change restarts it */
const UNLOCK_MS = 5 * 60 * 1000;
let token = '';
let expiry: ReturnType<typeof setTimeout> | undefined;

function setUntil(until: number): void {
  unlockUntil.value = until;
  clearTimeout(expiry);
  if (until > 0) {
    expiry = setTimeout(() => {
      if (unlockUntil.peek() <= Date.now()) {
        token = '';
        unlockUntil.value = 0;
      }
    }, until - Date.now() + 50);
  }
}

export async function loadPinInfo(): Promise<PinInfo | null> {
  try {
    const r = await fetch(at('/config/pin'), { headers: token ? { 'X-Haview-Unlock': token } : {} });
    if (!r.ok) return pinInfo.peek();
    const b = (await r.json()) as PinInfo & { until?: number };
    pinInfo.value = { required: b.required, source: b.source, canChange: b.canChange };
    if (token && !b.until) {
      token = '';
      setUntil(0);
    }
    return pinInfo.value;
  } catch {
    return pinInfo.peek();
  }
}

/** changes need the PIN right now. Not known yet (just after loading) counts
    as locked, so nothing opens in the moment before the answer arrives */
export function isLocked(): boolean {
  const info = pinInfo.peek();
  return !info || (info.required && unlockUntil.peek() <= Date.now());
}

/** headers for a change: the unlock token, the same-origin marker, and the
    dashboard this screen shows (for the change history) */
export function unlockHeaders(): Record<string, string> {
  return {
    'X-Haview': '1',
    'X-Haview-Profile': encodeURIComponent(currentProfileName()),
    ...(token ? { 'X-Haview-Unlock': token } : {}),
  };
}

/** a change went through: the server restarted the unlock, so do the same here */
export function touchUnlock(): void {
  if (token) setUntil(Date.now() + UNLOCK_MS);
}

/** the server said the PIN is needed: whatever this screen thought, it is locked */
export function markLocked(): void {
  token = '';
  setUntil(0);
  if (pinInfo.peek() && !pinInfo.peek()!.required) pinInfo.value = { ...pinInfo.peek()!, required: true };
}

/** after a fetch: true when the server refused it for want of the PIN */
export async function needsPin(r: Response): Promise<boolean> {
  if (r.status !== 401) return false;
  const b = (await r.clone().json().catch(() => null)) as { pin?: boolean } | null;
  if (b?.pin) markLocked();
  return !!b?.pin;
}

async function errorOf(r: Response): Promise<string> {
  const b = (await r.json().catch(() => null)) as { error?: string } | null;
  return b?.error || `Server returned ${r.status}.`;
}

/** why: what the PIN was asked for, for the change history */
export async function unlock(pin: string, why = ''): Promise<void> {
  const r = await fetch(at('/config/pin/unlock'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Haview': '1',
      'X-Haview-Profile': encodeURIComponent(currentProfileName()),
    },
    body: JSON.stringify({ pin, why }),
  });
  if (!r.ok) throw new Error(await errorOf(r));
  const b = (await r.json()) as { token: string; until: number };
  token = b.token;
  setUntil(b.until);
  // no PIN any more (removed on another screen): find that out instead of asking again
  if (!b.token) await loadPinInfo();
}

export async function lock(): Promise<void> {
  const t = token;
  token = '';
  setUntil(0);
  if (t) {
    await fetch(at('/config/pin/lock'), { method: 'POST', headers: { 'X-Haview': '1', 'X-Haview-Unlock': t } }).catch(
      () => undefined,
    );
  }
}

/** set, change or (with '') remove the PIN; this screen stays unlocked */
export async function changePin(pin: string): Promise<void> {
  const r = await fetch(at('/config/pin'), {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', ...unlockHeaders() },
    body: JSON.stringify({ pin }),
  });
  if (await needsPin(r)) throw new Error('Enter the current PIN first.');
  if (!r.ok) throw new Error(await errorOf(r));
  const had = pinInfo.peek()?.required;
  await loadPinInfo();
  // a first PIN: unlock with it, so whoever set it can carry on
  if (!had && pin) await unlock(pin, 'setting a PIN');
  if (!pin) {
    token = '';
    setUntil(0);
  }
}

/** ask for the PIN on screen; resolves true once unlocked (or when none is needed) */
export async function askPin(reason: string): Promise<boolean> {
  if (!pinInfo.peek()) await loadPinInfo();
  if (!pinInfo.peek()) return false; // can't reach haview: the server would refuse anyway
  if (!isLocked()) return true;
  return new Promise((resolve) => {
    const prev = pinPrompt.peek();
    pinPrompt.value = {
      reason,
      done: (ok) => {
        pinPrompt.value = null;
        prev?.done(ok);
        resolve(ok);
      },
    };
  });
}

/** run `fn` once this screen is unlocked (asking for the PIN if needed) */
export function withPin(reason: string, fn: () => void): void {
  if (pinInfo.peek() && !isLocked()) {
    fn();
    return;
  }
  void askPin(reason).then((ok) => ok && fn());
}

/**
 * fetch() for a change: sends the unlock, and when the server wants the PIN
 * (an unlock that ran out) asks for it and tries once more.
 */
export async function pinFetch(
  url: string,
  init: RequestInit = {},
  reason = 'Saving this change needs the PIN.',
): Promise<Response> {
  const go = () =>
    fetch(at(url), { ...init, headers: { ...((init.headers as Record<string, string>) ?? {}), ...unlockHeaders() } });
  let r = await go();
  if ((await needsPin(r)) && (await askPin(reason))) r = await go();
  if (r.ok) touchUnlock();
  return r;
}
