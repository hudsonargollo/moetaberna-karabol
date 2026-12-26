import { API_URL } from './config';

/** Uploaded files are stored as addresses on the api; links are used as they are. */
export const mediaSrc = (url: string | null | undefined) => (url?.startsWith('/') ? `${API_URL}${url}` : (url ?? ''));

export const isUploaded = (url: string | null | undefined) => Boolean(url?.startsWith('/screen-items/'));

/** Rejects a video this browser cannot show, before it is uploaded to a TV that cannot either. */
export function checkVideo(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const bad = () => reject(new Error('Este video no se puede reproducir. Usa un MP4 (H.264).'));
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.onloadedmetadata = () => (video.videoWidth > 0 ? resolve() : bad());
    video.onerror = bad;
    video.src = src;
  });
}
