import { useSyncExternalStore } from 'react';

// On-screen notices: whatever screen the patron is on, the news reaches them.
export type Toast = {
  id: number;
  title: string;
  body?: string;
  tone?: 'gold' | 'magenta' | 'cyan';
  action?: { label: string; run: () => void };
};

const MAX = 2;
const LIFE_MS = 6000;

let list: Toast[] = [];
let nextId = 1;
const subscribers = new Set<() => void>();
const emit = () => subscribers.forEach((fn) => fn());

export function buzz(pattern: number | number[] = 60) {
  // iOS Safari has no vibration; the notice on screen is the message.
  if (typeof navigator !== 'undefined') (navigator as { vibrate?: (p: number | number[]) => void }).vibrate?.(pattern);
}

export function dismissToast(id: number) {
  list = list.filter((t) => t.id !== id);
  emit();
}

export function notify(toast: Omit<Toast, 'id'>) {
  const id = nextId++;
  list = [...list.slice(1 - MAX), { ...toast, id }];
  emit();
  buzz();
  // One with something to press stays longer.
  setTimeout(() => dismissToast(id), toast.action ? LIFE_MS * 2 : LIFE_MS);
}

export function useToasts(): Toast[] {
  return useSyncExternalStore(
    (fn) => {
      subscribers.add(fn);
      return () => subscribers.delete(fn);
    },
    () => list,
  );
}
