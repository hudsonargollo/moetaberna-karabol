import { useEffect, useRef, useState } from 'react';
import type { AvatarChoice, AvatarConfig, AvatarEngine, AvatarThumbnails } from '../avatar3d/contract';

type Show = 'head' | 'body';

const look = (config: AvatarConfig, choice: AvatarChoice, id: string) => ({ ...config, [choice.id]: id });

// clothes barely show around a head: changing them does not redraw the head pictures
const key = (show: Show, config: AvatarConfig) =>
  JSON.stringify([show, show === 'head' ? { ...config, outfit: '', neck: '' } : config]);

/**
 * Pictures of the guest's own avatar wearing each option of the open tab, drawn
 * one at a time so a tap never waits for all of them.
 */
export function useThumbnails(engine: AvatarEngine | null, config: AvatarConfig | null, choices: AvatarChoice[]) {
  const studio = useRef<AvatarThumbnails | null>(null);
  const cache = useRef(new Map<string, string>());
  // While a new picture is on its way, the last one of that option stays up.
  const last = useRef(new Map<string, string>());
  const [, setDrawn] = useState(0);

  useEffect(
    () => () => {
      studio.current?.dispose();
      studio.current = null;
    },
    [],
  );

  useEffect(() => {
    if (!engine || !config) return;
    const queue = choices.flatMap((choice) => {
      const show = choice.show;
      if (show === 'color') return [];
      return choice.options
        .filter((o) => !o.extra || o.id === config[choice.id])
        .map((o) => ({ show, config: look(config, choice, o.id) }));
    });
    let timer: ReturnType<typeof setTimeout>;
    const next = () => {
      let job = queue.shift();
      while (job && cache.current.has(key(job.show, job.config))) job = queue.shift();
      if (!job) return;
      try {
        studio.current ??= engine.thumbnails();
        // a long session of changes must not keep every picture it ever drew
        if (cache.current.size > 200) cache.current.clear();
        cache.current.set(key(job.show, job.config), studio.current.picture(job.config, job.show));
      } catch {
        return; // no second WebGL context: the names still say what each option is
      }
      setDrawn((n) => n + 1);
      timer = setTimeout(next, 16);
    };
    timer = setTimeout(next, 60);
    return () => clearTimeout(timer);
  }, [engine, config, choices]);

  return (current: AvatarConfig, choice: AvatarChoice, id: string) => {
    if (choice.show === 'color') return undefined;
    const slot = `${choice.id}:${id}`;
    const fresh = cache.current.get(key(choice.show, look(current, choice, id)));
    if (fresh) last.current.set(slot, fresh);
    return fresh ?? last.current.get(slot);
  };
}
