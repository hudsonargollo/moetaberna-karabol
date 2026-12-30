import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';

// "Install the app": Android and desktop Chrome hand us a prompt to fire; iOS
// has none, so there the patron gets the two taps spelled out.

type PromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
export type InstallState = 'none' | 'prompt' | 'ios';

const DISMISSED_KEY = 'karaokebo:install-dismissed';
let deferred: PromptEvent | null = null;
let state: InstallState = 'none';
const subscribers = new Set<() => void>();

function set(next: InstallState) {
  state = next;
  subscribers.forEach((fn) => fn());
}

const dismissed = () => {
  try {
    return localStorage.getItem(DISMISSED_KEY) === '1';
  } catch {
    return false;
  }
};

export function watchInstall() {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return;
  const standalone =
    window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
  if (standalone || dismissed()) return;
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferred = event as PromptEvent;
    set('prompt');
  });
  window.addEventListener('appinstalled', () => set('none'));
  if (/iphone|ipad|ipod/i.test(navigator.userAgent)) set('ios');
}

export async function install() {
  if (!deferred) return;
  await deferred.prompt();
  await deferred.userChoice;
  deferred = null;
  set('none');
}

export function dismissInstall() {
  try {
    localStorage.setItem(DISMISSED_KEY, '1');
  } catch {
    // Private mode: it just comes back next visit.
  }
  set('none');
}

export function useInstall(): InstallState {
  return useSyncExternalStore(
    (fn) => {
      subscribers.add(fn);
      return () => subscribers.delete(fn);
    },
    () => state,
    () => state,
  );
}
