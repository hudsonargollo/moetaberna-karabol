// The web build as an installable app: the phone's screen stays put, and there
// is a manifest, icons and a service worker. Files live in ../../public and are
// served next to the app (under /app/ in production).

export function installPwa() {
  const base = location.pathname.startsWith('/app') ? '/app/' : '/';

  const meta = (name: string, content: string) => {
    let el = document.querySelector<HTMLMetaElement>(`meta[name="${name}"]`);
    if (!el) {
      el = document.createElement('meta');
      el.name = name;
      document.head.appendChild(el);
    }
    el.content = content;
  };
  const link = (rel: string, href: string) => {
    const el = document.createElement('link');
    el.rel = rel;
    el.href = href;
    document.head.appendChild(el);
  };

  // Locked like an app: no pinch or double-tap zoom, and the notch is ours.
  meta('viewport', 'width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover, interactive-widget=resizes-content');
  meta('theme-color', '#0c0a09');
  meta('mobile-web-app-capable', 'yes');
  meta('apple-mobile-web-app-capable', 'yes');
  meta('apple-mobile-web-app-status-bar-style', 'black');
  meta('apple-mobile-web-app-title', 'Moe');
  link('manifest', `${base}manifest.json`);
  link('apple-touch-icon', `${base}icons/apple-touch-icon.png`);
  // iOS ignores user-scalable=no; its pinch arrives as this gesture.
  document.addEventListener('gesturestart', (e) => e.preventDefault());

  // Not on a dev server: a cache would hide every change.
  if ('serviceWorker' in navigator && !__DEV__) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register(`${base}sw.js`, { scope: base }).catch(() => {});
    });
  }
}
