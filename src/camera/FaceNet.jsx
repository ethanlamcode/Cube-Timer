import React from 'react';
import { FACES, COLORS, COLOR_NAMES } from './cube-state';

export function FaceNet({ facelets, onChange, selectedColor = 'U', label = 'Cube state' }) {
  return <div className={`face-net ${onChange ? 'editable' : ''}`} role="group" aria-label={label}>
    {['U', 'L', 'F', 'R', 'B', 'D'].map(face => <div className={`net-face net-${face}`} key={face}>
      <span>{face}</span><div className="net-stickers">{Array.from({ length: 9 }, (_, tile) => {
        const index = FACES.indexOf(face) * 9 + tile, color = facelets?.[index];
        return onChange ? <button type="button" key={tile} aria-label={`${face} sticker ${tile + 1}: ${COLOR_NAMES[color] || 'unknown'}`} title={tile === 4 ? 'Center color' : 'Correct sticker color'} disabled={tile === 4} style={{ background: COLORS[color] || '#c5c8bf' }} onClick={() => onChange(index, selectedColor)}>{!color ? '?' : ''}</button> : <i key={tile} style={{ background: COLORS[color] || '#c5c8bf' }} aria-label={`${face} sticker ${tile + 1}: ${COLOR_NAMES[color] || 'unknown'}`}/>;
      })}</div>
    </div>)}
  </div>;
}
