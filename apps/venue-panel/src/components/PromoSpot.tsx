import { useEffect, useRef } from 'react';
import promo from '../assets/promo.mp4';
import './promo.css';

interface Props {
  qr: string;
  /** A night that takes requests; other nights the card says when to come. */
  karaoke: boolean;
  soundOn: boolean;
  onEnableSound: () => void;
  onDone: () => void;
}

// The house spot (15 s), full screen with the bar's live QR over its right-hand
// strip. It only runs while nobody is singing, and the board unmounts the music
// player meanwhile so the two never sound together.
export function PromoSpot({ qr, karaoke, soundOn, onEnableSound, onDone }: Props) {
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
          ref={(el) => {
            // React does not keep the muted attribute in step; autoplay needs it.
            if (el) el.muted = !soundOn;
          }}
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
      {!soundOn && (
        <button className="board-sound-btn" onClick={onEnableSound}>
          🔊 Toca para activar el sonido
        </button>
      )}
    </div>
  );
}
