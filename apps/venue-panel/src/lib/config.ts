// Karabol's SPA and its API are served from the SAME origin. The host's shared
// nginx (see /root/nginx.conf, "Consolidated Karabol Platform") serves the
// panel/board itself and proxies `/api/*` and `/socket.io/` to the
// `karaoke_api` container, so the browser never has to leave the page's own
// host.
//
// API calls must therefore be same-origin by default. A hard-coded host such as
// `https://karaoke.clubemkt.digital` sends the browser cross-origin to a
// hostname that resolves to a DIFFERENT app — Cloudflare answers it with the
// clubemkt.digital marketing page, which sends no CORS headers. That mismatch
// is what produced the console errors `ERR_FAILED 200 (OK)` / "blocked by CORS
// policy" on /venues/public and /queue/karabol/board.
//
// VITE_API_URL is only honoured when it is a real absolute http(s) URL, i.e.
// when the API genuinely lives on another host.
const explicit = (import.meta.env.VITE_API_URL as string | undefined)?.trim();

function defaultApiBase(): string {
  if (typeof window !== 'undefined' && window.location.origin) {
    return `${window.location.origin}/api`;
  }
  return 'https://karabol.clubemkt.online/api';
}

export const API_URL: string =
  explicit && /^https?:\/\//i.test(explicit) ? explicit.replace(/\/+$/, '') : defaultApiBase();
