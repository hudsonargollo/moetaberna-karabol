import { useSyncExternalStore } from 'react';

// The code on the bar's TV, asked for once a night: the server answers the first
// song request with `reason: 'code'`, and the request waits here while the
// patron types it (components/NightCodeSheet).

type Ask = { venueId: string; done: (confirmed: boolean) => void };

let current: (Ask & { promise: Promise<boolean> }) | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((listener) => listener());

export const nightCodeStore = {
  /** Resolves true once the code is accepted, false if the patron closes the sheet. */
  ask(venueId: string): Promise<boolean> {
    if (current) return current.promise;
    let resolve!: (confirmed: boolean) => void;
    const promise = new Promise<boolean>((r) => (resolve = r));
    current = {
      venueId,
      promise,
      done: (confirmed) => {
        current = null;
        emit();
        resolve(confirmed);
      },
    };
    emit();
    return promise;
  },
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const useNightCodeAsk = () => useSyncExternalStore(subscribe, () => current, () => null);
