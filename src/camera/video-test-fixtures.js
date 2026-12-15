import { FACES, patternToFacelets } from './cube-state.js';
import { gridPoints } from './vision.js';

export const VIDEO_PALETTE = { U: [240, 240, 240], D: [240, 220, 20], F: [20, 160, 50], B: [20, 60, 180], R: [180, 20, 20], L: [240, 100, 10] };
export const VIDEO_OUTLINES = {
  U: [{ x: .05, y: .2 }, { x: .3, y: .2 }, { x: .3, y: .8 }, { x: .05, y: .8 }],
  F: [{ x: .37, y: .2 }, { x: .62, y: .2 }, { x: .62, y: .8 }, { x: .37, y: .8 }],
  R: [{ x: .69, y: .2 }, { x: .94, y: .2 }, { x: .94, y: .8 }, { x: .69, y: .8 }],
};
export const TEST_SCRAMBLE = 'R U F2 L D B2 R2';
export const TEST_SOLUTION = ['R2', 'B2', "D'", "L'", 'F2', "U'", "R'"];
export function videoFrame(pattern, { dx = 0, dy = 0, hidden = [] } = {}) {
  const width = 320, height = 240, data = new Uint8ClampedArray(width * height * 4), colors = patternToFacelets(pattern);
  for (const [face, corners] of Object.entries(VIDEO_OUTLINES)) gridPoints(corners).forEach((point, i) => {
    const index = FACES.indexOf(face) * 9 + i;
    if (hidden.includes(index)) return;
    const cx = Math.round(point.x * (width - 1)) + dx, cy = Math.round(point.y * (height - 1)) + dy;
    for (let y = cy - 10; y <= cy + 10; y++) for (let x = cx - 9; x <= cx + 9; x++) if (x >= 0 && y >= 0 && x < width && y < height) data.set([...VIDEO_PALETTE[colors[index]], 255], (y * width + x) * 4);
  });
  return { width, height, data };
}
