import promo from '../assets/promo.mp4';
import './promo.css';

interface Props {
  qr: string;
  /** A night that takes requests; other nights the card says when to come. */
  karaoke: boolean;
}

// The house spot (15 s) on a loop, with the bar's live QR over its right-hand
// strip. Always silent. It fills the big screen only, never the mini-player,
// since nothing may cover a YouTube player.
export function PromoSpot({ qr, karaoke }: Props) {
  return (
    <div className="promo">
      <div className="promo-frame">
        <video
          // React does not keep the muted attribute in step; autoplay needs it.
          ref={(el) => {
            if (el) el.muted = true;
          }}
          muted
          loop
          src={promo}
          autoPlay
          playsInline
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
