import { mediaSrc } from '../lib/media';
import { showDateText } from '../lib/poster';
import type { ScreenSliderItem } from './BreakScreen';

/** One entry of the panel's Pantallas tab, as the TV shows it. */
export function ScreenSlide({ item }: { item: ScreenSliderItem }) {
  if (item.kind === 'TEXT') return <p className="brk-message">{item.text}</p>;
  // Uploaded posters come as a path on the API.
  if (item.kind === 'IMAGE') return <img src={mediaSrc(item.imageUrl)} alt="" className="brk-poster" />;
  return (
    <div className="brk-concert">
      <img src={mediaSrc(item.imageUrl)} alt="" className="brk-concert-art" />
      <div className="brk-concert-info">
        <span className="brk-kicker">En vivo en Moe</span>
        <strong>{item.text}</strong>
        {item.eventDate && <span className="brk-concert-date">{showDateText(item.eventDate)}</span>}
      </div>
    </div>
  );
}
