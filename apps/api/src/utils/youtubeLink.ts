// What a pasted YouTube link points at: a whole playlist, one video, or neither.
// Auto-generated "mix" lists (RD…) are not readable through the API, so a mix
// link counts as the single video it was copied from.

const VIDEO_ID = /^[\w-]{11}$/;
const PLAYLIST_ID = /^(PL|UU|FL|OLAK5uy_)[\w-]{10,}$/;

export function parseYoutubeLink(input: string): { listId?: string; videoId?: string } {
  const raw = input.trim();
  if (VIDEO_ID.test(raw)) return { videoId: raw };
  if (PLAYLIST_ID.test(raw)) return { listId: raw };
  try {
    const url = new URL(raw.includes('://') ? raw : `https://${raw}`);
    const short = url.hostname === 'youtu.be';
    if (!short && !/(^|\.)youtube\.com$/.test(url.hostname)) return {};
    const list = url.searchParams.get('list');
    if (list && PLAYLIST_ID.test(list)) return { listId: list };
    const id = short
      ? url.pathname.slice(1, 12)
      : (url.searchParams.get('v') ?? url.pathname.match(/\/(?:shorts|live|embed)\/([\w-]{11})/)?.[1]);
    return id && VIDEO_ID.test(id) ? { videoId: id } : {};
  } catch {
    return {};
  }
}
