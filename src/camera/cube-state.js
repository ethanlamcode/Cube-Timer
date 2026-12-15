import { puzzles } from 'cubing/puzzles';
import { KPattern } from 'cubing/kpuzzle';
import { Alg } from 'cubing/alg';

export const FACES = ['U', 'R', 'F', 'D', 'L', 'B'];
export const COLORS = { U: '#f4f4ed', R: '#d83939', F: '#35a665', D: '#efd238', L: '#f28a32', B: '#367bd2' };
export const COLOR_NAMES = { U: 'White', R: 'Red', F: 'Green', D: 'Yellow', L: 'Orange', B: 'Blue' };
export const FACE_UP = { U: 'B', R: 'U', F: 'U', D: 'F', L: 'U', B: 'U' };
export const SOLVED = FACES.flatMap(face => Array(9).fill(face));
export const EDGES = ['UF', 'UR', 'UB', 'UL', 'DF', 'DR', 'DB', 'DL', 'FR', 'FL', 'BR', 'BL'];
export const CORNERS = ['UFR', 'URB', 'UBL', 'ULF', 'DRF', 'DFL', 'DLB', 'DBR'];
const CENTERS = ['U', 'L', 'F', 'R', 'B', 'D'];
const NORMALS = { U: [0, 1, 0], D: [0, -1, 0], R: [1, 0, 0], L: [-1, 0, 0], F: [0, 0, 1], B: [0, 0, -1] };
const OPPOSITE = { U: 'D', D: 'U', F: 'B', B: 'F', L: 'R', R: 'L' };
export const MOVE_TOKENS = [...'URFDLBMESxyz', 'u', 'r', 'f', 'd', 'l', 'b'].flatMap(face => [face, `${face}'`, `${face}2`]);

function faceletIndex(face, [x, y, z]) {
  const [r, c] = { U: [z + 1, x + 1], D: [1 - z, x + 1], F: [1 - y, x + 1], B: [1 - y, 1 - x], R: [1 - y, 1 - z], L: [1 - y, z + 1] }[face];
  return FACES.indexOf(face) * 9 + r * 3 + c;
}
export function pieceIndices(name) {
  const position = [...name].reduce((sum, face) => sum.map((n, i) => n + NORMALS[face][i]), [0, 0, 0]);
  return [...name].map(face => faceletIndex(face, position));
}
const ORBITS = { EDGES, CORNERS, CENTERS };
const SLOTS = Object.fromEntries(Object.entries(ORBITS).map(([orbit, names]) => [orbit, names.map(pieceIndices)]));
let enginePromise;
export function cubeEngine() { return enginePromise ||= puzzles['3x3x3'].kpuzzle(); }

export function patternToFacelets(pattern) {
  const result = Array(54);
  for (const [orbit, names] of Object.entries(ORBITS)) {
    const { pieces, orientation } = pattern.patternData[orbit];
    names.forEach((name, slot) => SLOTS[orbit][slot].forEach((index, sticker) => {
      const count = name.length;
      result[index] = names[pieces[slot]][(sticker + orientation[slot]) % count];
    }));
  }
  return result;
}
function parity(permutation) {
  let count = 0;
  for (let i = 0; i < permutation.length; i++) for (let j = i + 1; j < permutation.length; j++) if (permutation[i] > permutation[j]) count++;
  return count % 2;
}
export async function faceletsToPattern(facelets) {
  if (!Array.isArray(facelets) || facelets.length !== 54 || facelets.some(c => !FACES.includes(c))) throw new Error('Scan all 54 stickers. Correct any unknown colors.');
  for (const face of FACES) {
    const count = facelets.filter(c => c === face).length;
    if (count !== 9) throw new Error(`${COLOR_NAMES[face]} has ${count} stickers; expected 9. Review the scan.`);
    if (facelets[FACES.indexOf(face) * 9 + 4] !== face) throw new Error(`The ${COLOR_NAMES[face]} center is on the wrong face. Check scan orientation.`);
  }
  const data = {};
  for (const [orbit, names] of Object.entries(ORBITS)) {
    const pieces = [], orientation = [];
    for (const indexes of SLOTS[orbit]) {
      const colors = indexes.map(i => facelets[i]);
      let found = false;
      for (let piece = 0; piece < names.length && !found; piece++) for (let turn = 0; turn < colors.length && !found; turn++) {
        if (colors.every((c, j) => c === names[piece][(j + turn) % colors.length])) {
          pieces.push(piece); orientation.push(turn); found = true;
        }
      }
      if (!found) throw new Error(`Invalid ${orbit === 'CORNERS' ? 'corner' : 'piece'} colors. Check the orientation of each captured face.`);
    }
    if (new Set(pieces).size !== pieces.length) throw new Error('A cube piece appears more than once. Check the scan colors and face orientation.');
    data[orbit] = { pieces, orientation };
  }
  if (data.EDGES.orientation.reduce((a, b) => a + b, 0) % 2) throw new Error('An edge is flipped. Check the scan or the physical cube.');
  if (data.CORNERS.orientation.reduce((a, b) => a + b, 0) % 3) throw new Error('A corner is twisted. Check the scan or the physical cube.');
  if (parity(data.EDGES.pieces) !== parity(data.CORNERS.pieces)) throw new Error('This arrangement has impossible parity. Review the scan.');
  data.CENTERS.orientationMod = Array(6).fill(1);
  return new KPattern(await cubeEngine(), data);
}
export function parseMoves(text) {
  const tokens = text.trim() ? text.trim().replace(/[’′]/g, "'").split(/\s+/) : [];
  if (tokens.length > 1500) throw new Error('Limit the reconstruction to 1,500 moves.');
  return tokens.map(token => {
    const normalized = token.replace(/^([URFDLB])w/, (_, face) => face.toLowerCase()).replace(/2'$/, '2');
    if (!MOVE_TOKENS.includes(normalized)) throw new Error(`Unknown move: ${token}. Use U R F D L B, M E S, wide moves, or x y z, with ' or 2.`);
    return normalized;
  });
}
export function stateKey(pattern) {
  return patternToFacelets(pattern).join('');
}
export function normalizedPattern(pattern) {
  if (pattern.patternData.CENTERS.pieces.every((v, i) => v === i)) return pattern;
  // Twenty-four whole-cube orientations. Normalize centers before judging progress.
  for (const prefix of ['', 'x', 'x2', "x'", 'z', "z'"]) for (const suffix of ['', 'y', 'y2', "y'"]) {
    const p = pattern.applyAlg(`${prefix} ${suffix}`);
    if (p.patternData.CENTERS.pieces.every((v, i) => v === i)) return p;
  }
  return pattern;
}
export function progressOf(pattern, crossFace = 'U') {
  const p = normalizedPattern(pattern);
  const correct = (orbit, i) => p.patternData[orbit].pieces[i] === i && p.patternData[orbit].orientation[i] === 0;
  const cross = EDGES.reduce((count, piece, i) => count + Number(piece.includes(crossFace) && correct('EDGES', i)), 0);
  const pairs = CORNERS.reduce((count, corner, i) => {
    if (!corner.includes(crossFace)) return count;
    const sides = [...corner].filter(c => c !== crossFace).sort().join('');
    const edge = EDGES.findIndex(e => [...e].sort().join('') === sides);
    return count + Number(correct('CORNERS', i) && correct('EDGES', edge));
  }, 0);
  const facelets = patternToFacelets(p);
  const opposite = OPPOSITE[crossFace];
  const lastFace = facelets.slice(FACES.indexOf(opposite) * 9, FACES.indexOf(opposite) * 9 + 9).every(c => c === opposite);
  const solved = facelets.every((c, i) => c === SOLVED[i]);
  const stage = solved ? 'Solved' : cross < 4 ? 'Cross' : pairs < 4 ? 'F2L' : !lastFace ? 'OLL' : 'PLL';
  return { cross, pairs, lastFace, solved, stage };
}
export async function recoverScramble(facelets) {
  const pattern = await faceletsToPattern(facelets);
  if (progressOf(pattern).solved) return { pattern, scramble: '', solution: '' };
  const { experimentalSolve3x3x3IgnoringCenters } = await import('cubing/search');
  const solutionAlg = await experimentalSolve3x3x3IgnoringCenters(pattern);
  if (!progressOf(pattern.applyAlg(solutionAlg)).solved) throw new Error('Could not verify a solution for this scan.');
  const scramble = solutionAlg.invert().toString();
  const recreated = (await cubeEngine()).defaultPattern().applyAlg(scramble);
  if (stateKey(recreated) !== stateKey(pattern)) throw new Error('The recovered scramble did not match the scanned cube. Rescan the faces.');
  return { pattern, scramble, solution: solutionAlg.toString() };
}
export function inverseMoves(moves) { return new Alg(moves.join(' ')).invert().toString(); }

export function matchObservation(pattern, observation, { maxMismatch = 1, minMargin = 3 } = {}) {
  const usable = observation.filter(o => o.color && o.confidence >= 0.62);
  const facesSeen = new Set(usable.map(o => Math.floor(o.index / 9)));
  if (usable.length < 25 || facesSeen.size < 3) return { status: 'uncertain', reason: 'Keep all three faces visible and still.' };
  const candidates = ['', ...MOVE_TOKENS].map(move => {
    const next = move ? pattern.applyMove(move) : pattern;
    const facelets = patternToFacelets(next);
    const mismatches = usable.reduce((sum, o) => sum + Number(facelets[o.index] !== o.color), 0);
    return { move, pattern: next, mismatches };
  }).sort((a, b) => a.mismatches - b.mismatches);
  const [first, second] = candidates;
  if (first.mismatches > maxMismatch) return { status: 'uncertain', reason: 'View does not match the tracked state. Review missed moves.' };
  if (second.mismatches - first.mismatches < minMargin) return { status: 'uncertain', reason: 'More than one move fits this view.' };
  return { status: first.move ? 'move' : 'unchanged', ...first, confidence: 1 - first.mismatches / usable.length };
}

export function analyzeReconstruction(initialPattern, entries, crossFace = 'U', gaps = []) {
  let pattern = initialPattern;
  const timeline = [];
  const insights = [];
  const seen = new Map([[stateKey(pattern), 0]]);
  let lastLoopEnd = -1;
  const moves = entries.map(e => e.move);
  parseMoves(moves.join(' '));
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    pattern = pattern.applyMove(entry.move);
    timeline.push({ ...entry, index: i + 1, progress: progressOf(pattern, crossFace), facelets: patternToFacelets(pattern) });
    const key = stateKey(pattern);
    const before = seen.get(key);
    if (before !== undefined && before >= lastLoopEnd && i + 1 - before > 1) {
      const turns = entries.slice(before, i + 1).filter(e => !/^[xyz]/.test(e.move)).length;
      if (turns) insights.push({ type: 'loop', start: before + 1, end: i + 1, title: 'Returns to the same state', detail: `${entries.slice(before, i + 1).map(e => e.move).join(' ')} returns every sticker to its previous position (${turns} turns).` });
      lastLoopEnd = i + 1;
    }
    seen.set(key, i + 1);
  }
  for (let i = 0; i < moves.length;) {
    let j = i + 1;
    while (j < moves.length && moves[j][0] === moves[i][0]) j++;
    if (j > i + 1) {
      const amount = moves.slice(i, j).reduce((sum, m) => sum + (m.endsWith('2') ? 2 : m.endsWith("'") ? 3 : 1), 0) % 4;
      const replacement = amount ? moves[i][0] + (amount === 2 ? '2' : amount === 3 ? "'" : '') : 'no move';
      insights.push({ type: 'merge', start: i + 1, end: j, title: 'Combine consecutive turns', detail: `${moves.slice(i, j).join(' ')} → ${replacement}. Saves ${j - i - Number(Boolean(amount))} move(s) in this reconstruction.` });
    }
    i = j;
  }
  const rotations = moves.filter(m => /^[xyz]/.test(m)).length;
  if (rotations) insights.push({ type: 'rotation', title: 'Review regrips', detail: `${rotations} whole-cube rotation(s). Some are useful; check whether any can be avoided.` });
  for (let i = 1; i < entries.length; i++) {
    const previous = entries[i - 1], current = entries[i];
    if (!['camera', 'video'].includes(previous.source) || previous.source !== current.source || !Number.isFinite(previous.time) || !Number.isFinite(current.time)) continue;
    const duration = current.time - previous.time;
    if (duration >= 1500 && !gaps.some(g => g.start <= current.time && g.end >= previous.time)) insights.push({ type: 'pause', start: i, end: i + 1, title: 'Timing gap to review', detail: `${(duration / 1000).toFixed(1)}s between detected moves. This may be a pause or an unobserved movement; check the video.` });
  }
  const turnCount = moves.length - rotations;
  return { timeline, insights, rotations, turnCount, final: progressOf(pattern, crossFace), facelets: patternToFacelets(pattern), gaps };
}
