import { useEffect, useRef } from 'react';
import promo from '../assets/promo.mp4';
import still1 from '../assets/promo-still-1.webp';
import still2 from '../assets/promo-still-2.webp';
import still3 from '../assets/promo-still-3.webp';
import still4 from '../assets/promo-still-4.webp';
import still5 from '../assets/promo-still-5.webp';
import './promo.css';

interface Props {
  qr: string;
  /** A night that takes requests; other nights the card says when to come. */
  karaoke: boolean;
  /** Another video is on screen: show the spot's scenes as pictures. */
  still: boolean;
}

const STILLS = [still1, still2, still3, still4, still5];

/** Removing a <video> does not free the TV's decoder at once; emptying it does. */
function release(video: HTMLVideoElement) {
  video.pause();
  video.removeAttribute('src');
  video.load();
}

function SpotVideo() {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    // React does not keep the muted attribute in step; autoplay needs it.
    video.muted = true;
    video.src = promo;
    void video.play().catch(() => {});
    return () => release(video);
  }, []);
  return <video ref={ref} muted loop playsInline />;
}

// The house spot (15 s) on a loop, with the bar's live QR over its right-hand
// strip. Always silent. It fills the big screen only, never the mini-player,
// since nothing may cover a YouTube player. Many TVs can decode only one video
// at a time, so while a song plays the spot is shown as its five scenes.
export function PromoSpot({ qr, karaoke, still }: Props) {
  return (
    <div className="promo">
      <div className="promo-frame">
        {still ? (
          <div className="promo-stills">
            {STILLS.map((src) => (
              <img key={src} src={src} alt="" />
            ))}
          </div>
        ) : (
          <SpotVideo />
        )}
        <div className="promo-qr">
          <strong>Escanea</strong>
          <img src={qr} alt="Código QR para pedir canciones" />
          <span>{karaoke ? 'Pide tu canción desde tu mesa' : 'Karaoke miércoles y jueves'}</span>
        </div>
      </div>
    </div>
  );
}
