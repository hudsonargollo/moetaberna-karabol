import { type ReactNode } from 'react';
import { cleanSongTitle } from '@karaokebo/shared';
import './stage.css';

interface Props {
  /** 1 is the next singer. */
  turn: number;
  /** The singer's photo or initials. */
  face: ReactNode;
  singer: string;
  table: string;
  title: string;
  mode: 'SOLO' | 'DUO' | 'BATTLE';
  eta?: string;
}

/** One waiting song, in La Lista's column and rolling along the bottom bar. */
export function QueueCard({ turn, face, singer, table, title, mode, eta }: Props) {
  return (
    <div className={`qcard${turn === 1 ? ' qcard--next' : ''}`}>
      <div className="qcard-face">
        {face}
        <span className="qcard-turn">{turn}</span>
      </div>
      <div className="qcard-text">
        <strong className="qcard-singer">{singer}</strong>
        <span className="qcard-song">{cleanSongTitle(title)}</span>
        <span className="qcard-meta">
          <span>{table}</span>
          {mode !== 'SOLO' && <span className="qcard-mode">{mode === 'BATTLE' ? 'Battle' : 'Dúo'}</span>}
          {(turn === 1 || eta) && <span className="qcard-eta">{turn === 1 ? 'Siguiente' : eta}</span>}
        </span>
      </div>
    </div>
  );
}
