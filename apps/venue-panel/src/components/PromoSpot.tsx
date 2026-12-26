import { useEffect, useRef } from 'react';
import promo from '../assets/promo.mp4';
import './promo.css';

interface Props {
  qr: string;
  /** A night that takes requests; other nights the card says when to come. */
  karaoke: boolean;
  onDone: () => void;
}

// The house spot (15 s), full screen with the bar's live QR over its right-hand
// strip. Always silent. It only runs while nobody is singing, and the board
// unmounts the music player meanwhile, since nothing may cover a YouTube player.
export function PromoSpot({ qr, karaoke, onDone }: Props) {
  const done = useRef(onDone);
  done.current = onDone;
  // A TV that cannot play the file must not sit on a black screen.
  useEffect(() => {
    const timer = setTimeout(() => done.current(), 20_000);
    return () => clearTimeout(timer);
  }, []);

  return (
    <div className="promo">
      <div className="promo-frame">
        <video
          // React does not keep the muted attribute in step; autoplay needs it.
          ref={(el) => {
            if (el) el.muted = true;
          }}
          muted
          src={promo}
          autoPlay
          playsInline
          onEnded={() => done.current()}
          onError={() => done.current()}
        />
        <div className="promo-qr">
          <strong>Escanea</strong>
          <img src={qr} alt="Código QR para pedir canciones" />
          <span>{karaoke ? 'Pide tu canción desde tu mesa' : 'Karaoke miércoles y jueves'}</span>
        </div>
      </div>
    </div>
  );
}
