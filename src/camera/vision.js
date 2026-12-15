import { FACES } from './cube-state.js';

export function rgbToLab(rgb) {
  const [r, g, b] = rgb.map(v => { const n = v / 255; return n > 0.04045 ? ((n + 0.055) / 1.055) ** 2.4 : n / 12.92; });
  const xyz = [(r * 0.4124564 + g * 0.3575761 + b * 0.1804375) / 0.95047, r * 0.2126729 + g * 0.7151522 + b * 0.072175, (r * 0.0193339 + g * 0.119192 + b * 0.9503041) / 1.08883];
  const [x, y, z] = xyz.map(v => v > 0.008856 ? Math.cbrt(v) : 7.787 * v + 16 / 116);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
export function classifyColor(rgb, palette) {
  if (!palette || FACES.some(face => !palette[face])) return { color: null, confidence: 0 };
  const lab = rgbToLab(rgb);
  const distances = FACES.map(face => {
    const target = rgbToLab(palette[face]);
    return { face, distance: Math.sqrt((lab[0] - target[0]) ** 2 * 0.3 + (lab[1] - target[1]) ** 2 + (lab[2] - target[2]) ** 2) };
  }).sort((a, b) => a.distance - b.distance);
  const [best, next] = distances;
  const confidence = Math.max(0, Math.min(1, 1 - best.distance / 65)) * Math.min(1, (next.distance - best.distance) / 18);
  return { color: confidence >= 0.62 ? best.face : null, confidence };
}
export function validatePalette(palette) {
  for (let i = 0; i < FACES.length; i++) {
    if (!palette[FACES[i]]) throw new Error('Capture all six face centers first.');
    const a = rgbToLab(palette[FACES[i]]);
    for (let j = 0; j < i; j++) {
      const b = rgbToLab(palette[FACES[j]]);
      if (Math.hypot(a[1] - b[1], a[2] - b[2], (a[0] - b[0]) * 0.5) < 18) throw new Error('Two center colors look too similar. Rescan in even light without glare.');
    }
  }
}
function solveLinear(matrix, vector) {
  const a = matrix.map((row, i) => [...row, vector[i]]);
  const n = vector.length;
  for (let i = 0; i < n; i++) {
    let pivot = i;
    for (let j = i + 1; j < n; j++) if (Math.abs(a[j][i]) > Math.abs(a[pivot][i])) pivot = j;
    [a[i], a[pivot]] = [a[pivot], a[i]];
    if (Math.abs(a[i][i]) < 1e-10) throw new Error('Face outline is too narrow. Reposition the cube.');
    const scale = a[i][i];
    for (let k = i; k <= n; k++) a[i][k] /= scale;
    for (let j = 0; j < n; j++) if (j !== i) {
      const factor = a[j][i];
      for (let k = i; k <= n; k++) a[j][k] -= a[i][k] * factor;
    }
  }
  return a.map(row => row[n]);
}
export function gridPoints(corners) {
  if (corners.length !== 4) throw new Error('Mark four corners per face.');
  let sign = 0, area = 0;
  for (let i = 0; i < 4; i++) {
    const a = corners[i], b = corners[(i + 1) % 4], c = corners[(i + 2) % 4];
    if (![a.x, a.y].every(v => Number.isFinite(v) && v >= 0 && v <= 1)) throw new Error('Place the outline inside the camera view.');
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (Math.abs(cross) < 0.0001 || (sign && Math.sign(cross) !== sign)) throw new Error('Mark corners clockwise: top-left, top-right, bottom-right, bottom-left.');
    sign = Math.sign(cross); area += a.x * b.y - b.x * a.y;
  }
  if (Math.abs(area / 2) < 0.005) throw new Error('Move the cube closer so the face is larger.');
  const matrix = [], vector = [];
  [[0, 0], [1, 0], [1, 1], [0, 1]].forEach(([u, v], i) => {
    const { x, y } = corners[i];
    matrix.push([u, v, 1, 0, 0, 0, -u * x, -v * x], [0, 0, 0, u, v, 1, -u * y, -v * y]);
    vector.push(x, y);
  });
  const h = solveLinear(matrix, vector);
  return Array.from({ length: 9 }, (_, i) => {
    const u = (i % 3 + 0.5) / 3, v = (Math.floor(i / 3) + 0.5) / 3;
    const d = h[6] * u + h[7] * v + 1;
    return { x: (h[0] * u + h[1] * v + h[2]) / d, y: (h[3] * u + h[4] * v + h[5]) / d };
  });
}
export function scanCorners(width, height) {
  const side = Math.min(width, height) * 0.62;
  const x = (width - side) / 2 / width, y = (height - side) / 2 / height;
  return [{ x, y }, { x: 1 - x, y }, { x: 1 - x, y: 1 - y }, { x, y: 1 - y }];
}
export function sampleColors(image, points) {
  const { data, width, height } = image;
  const radius = Math.max(1, Math.round(Math.min(width, height) * 0.006));
  return points.map(point => {
    const channels = [[], [], []];
    const cx = Math.round(point.x * (width - 1)), cy = Math.round(point.y * (height - 1));
    for (let y = Math.max(0, cy - radius); y <= Math.min(height - 1, cy + radius); y++) for (let x = Math.max(0, cx - radius); x <= Math.min(width - 1, cx + radius); x++) {
      const offset = (y * width + x) * 4;
      channels.forEach((values, c) => values.push(data[offset + c]));
    }
    return channels.map(values => { values.sort((a, b) => a - b); return values[Math.floor(values.length / 2)] ?? 0; });
  });
}
export function readObservation(image, outlines, palette) {
  return Object.entries(outlines).flatMap(([face, corners]) => sampleColors(image, gridPoints(corners)).map((rgb, i) => ({ index: FACES.indexOf(face) * 9 + i, ...classifyColor(rgb, palette) })));
}

export class StableMoveTracker {
  constructor(pattern, { dwellMs = 180, minFrames = 3 } = {}) {
    this.pattern = pattern; this.dwellMs = dwellMs; this.minFrames = minFrames; this.pending = null;
  }
  accept(match, now) {
    if (match.status !== 'move') { this.pending = null; return null; }
    if (this.pending?.move !== match.move) this.pending = { move: match.move, since: now, frames: 0 };
    this.pending.frames++;
    if (now - this.pending.since < this.dwellMs || this.pending.frames < this.minFrames) return null;
    this.pattern = match.pattern; this.pending = null;
    return { move: match.move, time: now, source: 'camera', confidence: match.confidence };
  }
}
