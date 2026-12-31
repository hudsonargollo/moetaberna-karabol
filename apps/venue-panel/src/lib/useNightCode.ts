import { useEffect, useState } from 'react';
import { API_URL } from './config';

const POLL_MS = 30_000;

/**
 * Tonight's door code, for this screen. The TV keeps its own key once a staff
 * sign-in on it has fetched the code, so the sign-in is needed only once a year.
 * `undefined` while unknown, `null` when this screen is not allowed to see it.
 */
export function useNightCode(venue: string): string | null | undefined {
  const [code, setCode] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    if (!venue) return;
    let stopped = false;
    const keyName = `tvKey:${venue}`;
    const load = async () => {
      const keys = [localStorage.getItem(keyName), localStorage.getItem('token')].filter((k): k is string => Boolean(k));
      for (const key of keys) {
        const res = await fetch(`${API_URL}/night-code/${encodeURIComponent(venue)}`, {
          headers: { Authorization: `Bearer ${key}` },
          cache: 'no-store',
        }).catch(() => null);
        if (stopped) return;
        // A dropped connection keeps the code already on screen.
        if (!res || res.status >= 500) return;
        if (res.ok) {
          const body = (await res.json()) as { code: string; tvKey: string };
          localStorage.setItem(keyName, body.tvKey);
          setCode(body.code);
          return;
        }
      }
      setCode(null);
    };
    void load();
    const timer = setInterval(load, POLL_MS);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [venue]);

  return code;
}
