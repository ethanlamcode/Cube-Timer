import { FACES, MOVE_TOKENS, patternToFacelets } from './cube-state.js';
import { gridPoints, sampleColors, readObservation, validatePalette } from './vision.js';

export const VIDEO_FACES = ['U', 'F', 'R'];
export const CORNER_LABELS = {
  U: ['back-left', 'back-right', 'front-right', 'front-left'],
  F: ['top-left', 'top-right', 'bottom-right', 'bottom-left'],
  R: ['top-front', 'top-back', 'bottom-back', 'bottom-front'],
};
const median = values => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];

export function calibrateFromState(image, outlines, pattern) {
  const colors = patternToFacelets(pattern), samples = Object.fromEntries(FACES.map(f => [f, []]));
  for (const face of VIDEO_FACES) sampleColors(image, gridPoints(outlines[face])).forEach((rgb, i) => samples[colors[FACES.indexOf(face) * 9 + i]].push(rgb));
  return Object.fromEntries(FACES.filter(f => samples[f].length).map(face => [face, [0, 1, 2].map(c => median(samples[face].map(rgb => rgb[c])))]));
}

export function scoreVideoObservation(pattern, observation) {
  const usable = observation.filter(o => o.color && o.confidence >= 0.62);
  const faces = new Set(usable.map(o => Math.floor(o.index / 9)));
  if (usable.length < 18 || faces.size < 3) return { status: 'uncertain', reason: 'Too many stickers are hidden or blurred.' };
  const facelets = patternToFacelets(pattern);
  return { usable, mismatches: usable.filter(o => facelets[o.index] !== o.color).length };
}

// Cache the physically possible next states. Two consistent frames are enough
// for recorded footage; unlike the live tracker there is no 180 ms dwell.
export class VideoMoveTracker {
  constructor(pattern) { this.pattern = pattern; this.pending = null; this.candidates = null; }
  observe(observation, time) {
    const pendingTime = this.pending?.time;
    const evidence = scoreVideoObservation(this.pattern, observation);
    if (!evidence.usable) { this.pending = null; return { ...evidence, unconfirmedSince: pendingTime }; }
    this.candidates ||= ['', ...MOVE_TOKENS].map(move => {
      const pattern = move ? this.pattern.applyMove(move) : this.pattern;
      return { move, pattern, facelets: patternToFacelets(pattern) };
    });
    const ranked = this.candidates.map(candidate => ({ ...candidate, mismatches: evidence.usable.filter(o => candidate.facelets[o.index] !== o.color).length })).sort((a, b) => a.mismatches - b.mismatches);
    const [best, next] = ranked;
    if (best.mismatches > 1 || next.mismatches - best.mismatches < 2) {
      this.pending = null;
      return { status: 'uncertain', unconfirmedSince: pendingTime, reason: best.mismatches > 1 ? 'Blur, missed turns, or an outline that no longer fits.' : 'More than one move fits the visible stickers.' };
    }
    if (!best.move) { this.pending = null; return { status: 'unchanged', unconfirmedSince: pendingTime }; }
    if (this.pending?.move !== best.move) {
      this.pending = { move: best.move, time };
      return { status: 'pending', unconfirmedSince: pendingTime };
    }
    if (time - this.pending.time < 12) return { status: 'pending' };
    const entry = { move: best.move, time: this.pending.time, confirmedAt: time, source: 'video', confidence: 1 - best.mismatches / evidence.usable.length };
    this.pattern = best.pattern; this.pending = null; this.candidates = null;
    return { status: 'move', entry };
  }
}

// Estimate small image translations from textured patches around face centers.
// Require forward/backward consistency and agreement between at least two
// centers, so a moving layer or a hand cannot drag one outline independently.
export function followCubeTranslation(previous, current, outlines, search = 6) {
  if (previous.width !== current.width || previous.height !== current.height) return { outlines, reliable: false };
  const { width, height } = current;
  const gray = (frame, x, y) => {
    const i = (y * width + x) * 4;
    return (frame.data[i] + frame.data[i + 1] * 2 + frame.data[i + 2]) / 4;
  };
  function match(a, b, x, y, radius) {
    if (x - radius - search < 0 || y - radius - search < 0 || x + radius + search >= width || y + radius + search >= height) return null;
    const samples = [];
    for (let v = -radius; v <= radius; v += 2) for (let u = -radius; u <= radius; u += 2) samples.push({ u, v, value: gray(a, x + u, y + v) });
    const mean = samples.reduce((sum, s) => sum + s.value, 0) / samples.length;
    const variance = samples.reduce((sum, s) => sum + (s.value - mean) ** 2, 0) / samples.length;
    if (variance < 50) return null;
    let best = { cost: Infinity };
    for (let dy = -search; dy <= search; dy++) for (let dx = -search; dx <= search; dx++) {
      const cost = samples.reduce((sum, s) => sum + Math.abs(s.value - gray(b, x + dx + s.u, y + dy + s.v)), 0) / samples.length;
      if (cost < best.cost) best = { dx, dy, cost };
    }
    return best.cost <= 20 && Math.abs(best.dx) < search && Math.abs(best.dy) < search ? best : null;
  }
  const offsets = [];
  for (const face of VIDEO_FACES) {
    const points = gridPoints(outlines[face]), center = points[4];
    const x = Math.round(center.x * (width - 1)), y = Math.round(center.y * (height - 1));
    const radius = Math.max(4, Math.min(16, Math.round(Math.hypot((points[5].x - center.x) * width, (points[5].y - center.y) * height) * 0.6)));
    const forward = match(previous, current, x, y, radius);
    if (!forward) continue;
    const reverse = match(current, previous, x + forward.dx, y + forward.dy, radius);
    if (reverse && Math.hypot(forward.dx + reverse.dx, forward.dy + reverse.dy) <= 1.5) offsets.push(forward);
  }
  const agreement = offsets.map(a => offsets.filter(b => Math.hypot(a.dx - b.dx, a.dy - b.dy) <= 2)).sort((a, b) => b.length - a.length)[0];
  if (!agreement || agreement.length < 2) return { outlines, reliable: false };
  const dx = median(agreement.map(o => o.dx)) / (width - 1), dy = median(agreement.map(o => o.dy)) / (height - 1);
  const moved = Object.fromEntries(VIDEO_FACES.map(face => [face, outlines[face].map(p => ({ x: p.x + dx, y: p.y + dy }))]));
  if (Object.values(moved).flat().some(p => p.x < 0 || p.x > 1 || p.y < 0 || p.y > 1)) return { outlines, reliable: false };
  return { outlines: moved, reliable: true };
}

export async function reconstructVideo({ readFrameAt, initialPattern, outlines, palette, start, end, fps = 30, followMotion = true, maxMoves = 1500, signal, onProgress = () => {} }) {
  if (![start, end, fps].every(Number.isFinite) || start < 0 || end - start < 1 / fps || end - start > 600 || ![15, 30, 60].includes(fps)) throw new Error('Choose a range of at least one sampling interval, up to 10 minutes, and a valid frame sampling rate.');
  if (!Number.isInteger(maxMoves) || maxMoves < 1 || maxMoves > 1500) throw new Error('Leave space for detected moves within the 1,500-move limit.');
  for (const face of VIDEO_FACES) gridPoints(outlines[face] || []);
  validatePalette(palette);
  const tracker = new VideoMoveTracker(initialPattern), entries = [], gaps = [];
  const count = Math.ceil((end - start) * fps);
  let previous, currentOutlines = outlines, gap = null, lastTime = start * 1000, processed = 0, cancelled = false, pendingSince = null;
  const closeGap = time => { if (gap) gaps.push({ ...gap, end: Math.max(gap.start, time) }); gap = null; };
  try {
    for (let i = 0; i <= count; i++) {
      if (signal?.aborted) { cancelled = true; break; }
      const seconds = Math.min(start + i / fps, end - 0.001);
      const frame = await readFrameAt(seconds, signal);
      if (signal?.aborted) { cancelled = true; break; }
      let motionReliable = true;
      if (previous && followMotion) {
        const followed = followCubeTranslation(previous, frame, currentOutlines);
        currentOutlines = followed.outlines; motionReliable = followed.reliable;
      }
      const observation = readObservation(frame, currentOutlines, palette);
      if (!i) {
        const first = scoreVideoObservation(initialPattern, observation);
        if (!first.usable || first.mismatches > 1) throw new Error('The starting frame does not match the cube state. Check the scramble, starting orientation, face corners, and sampled colors, or choose a clearer frame before the first turn.');
      }
      const time = seconds * 1000;
      const match = tracker.observe(observation, time);
      if (match.unconfirmedSince != null) gap ||= { start: match.unconfirmedSince, reason: 'A possible move was visible for only one frame.' };
      // Poor motion estimates are tolerated only when the sticker evidence
      // still uniquely matches. Otherwise retain the interval for review.
      if (match.status === 'uncertain') {
        gap ||= { start: pendingSince ?? lastTime, reason: !motionReliable ? 'Cube moved out of alignment or was obscured.' : match.reason };
        pendingSince = null;
      } else if (match.status === 'pending') {
        pendingSince ??= time;
      } else {
        closeGap(time); pendingSince = null;
      }
      if (match.entry) entries.push(match.entry);
      previous = frame; lastTime = time; processed++;
      if (i % 5 === 0 || i === count) onProgress({ fraction: i / count, time, moves: entries.length, outlines: currentOutlines });
      if (entries.length >= maxMoves) { cancelled = true; break; }
      // Yield to rendering and the Cancel button even with cached video seeks.
      if (i % 5 === 0) await new Promise(resolve => setTimeout(resolve, 0));
    }
  } catch (error) {
    if (error.name !== 'AbortError') throw error;
    cancelled = true;
  }
  if (pendingSince !== null) gap ||= { start: pendingSince, reason: 'The clip ended before a possible move was confirmed.' };
  closeGap(lastTime);
  return { entries, gaps, cancelled, processed, analyzedUntil: lastTime, finalPattern: tracker.pattern, outlines: currentOutlines, sampleRate: fps };
}
