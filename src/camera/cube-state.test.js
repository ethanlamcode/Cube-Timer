import test from 'node:test';
import assert from 'node:assert/strict';
import { cubeEngine, SOLVED, FACES, MOVE_TOKENS, patternToFacelets, faceletsToPattern, pieceIndices, parseMoves, progressOf, matchObservation, analyzeReconstruction, stateKey, normalizedPattern } from './cube-state.js';
import { gridPoints, classifyColor, sampleColors, validatePalette, StableMoveTracker } from './vision.js';

test('scanned stickers map to real cubing.js moves and round-trip through valid physical states', async () => {
  const puzzle = await cubeEngine();
  assert.deepEqual(patternToFacelets(puzzle.defaultPattern()), SOLVED);
  const r = patternToFacelets(puzzle.defaultPattern().applyMove('R'));
  assert.deepEqual([r[2], r[5], r[8]], ['F', 'F', 'F']);
  const u = patternToFacelets(puzzle.defaultPattern().applyMove('U'));
  assert.deepEqual(u.slice(18, 21), ['R', 'R', 'R']);
  for (const move of MOVE_TOKENS.filter(m => /^[URFDLB]/.test(m))) {
    const pattern = puzzle.defaultPattern().applyAlg(`R U2 F' L D B2 ${move}`);
    const restored = await faceletsToPattern(patternToFacelets(pattern));
    assert.equal(stateKey(restored), stateKey(pattern));
    assert.deepEqual(restored.patternData.EDGES, pattern.patternData.EDGES);
    assert.deepEqual(restored.patternData.CORNERS, pattern.patternData.CORNERS);
  }
});
test('rejects flipped edges, twisted corners, wrong counts, and impossible parity', async () => {
  const flipped = [...SOLVED], [a, b] = pieceIndices('UF');
  [flipped[a], flipped[b]] = [flipped[b], flipped[a]];
  await assert.rejects(faceletsToPattern(flipped), /flipped/);
  const twisted = [...SOLVED], [c, d, e] = pieceIndices('UFR');
  [twisted[c], twisted[d], twisted[e]] = [twisted[d], twisted[e], twisted[c]];
  await assert.rejects(faceletsToPattern(twisted), /twisted/);
  const swapped = [...SOLVED], one = pieceIndices('UF'), two = pieceIndices('UR');
  one.forEach((index, i) => { [swapped[index], swapped[two[i]]] = [swapped[two[i]], swapped[index]]; });
  await assert.rejects(faceletsToPattern(swapped), /parity/);
  const wrong = [...SOLVED]; wrong[0] = 'R';
  await assert.rejects(faceletsToPattern(wrong), /expected 9/);
});
test('progress is orientation-independent and detects actual solved state', async () => {
  const solved = (await cubeEngine()).defaultPattern();
  for (const orientation of ['x', "y'", 'z2', 'x y z']) assert.equal(progressOf(solved.applyAlg(orientation)).solved, true);
  const p = progressOf(solved.applyAlg('D'), 'U');
  assert.equal(p.cross, 4); assert.equal(p.pairs, 4); assert.equal(p.stage, 'PLL');
  assert.equal(progressOf(solved.applyAlg('R')).solved, false);
});
test('three-face observations identify a real turn and reject occlusion or multi-turn gaps', async () => {
  const start = (await cubeEngine()).defaultPattern().applyAlg("R U F2 L D' B R2");
  const observe = pattern => patternToFacelets(pattern).map((color, index) => ({ color, index, confidence: 1 })).filter(o => ['U', 'R', 'F'].includes(FACES[Math.floor(o.index / 9)]));
  for (const move of ['R', "U'", 'F2', 'L', "B'", 'D2', 'x', 'y', 'z']) {
    const match = matchObservation(start, observe(start.applyMove(move)));
    assert.equal(match.status, 'move', move); assert.equal(match.move, move);
  }
  assert.equal(matchObservation(start, observe(start)).status, 'unchanged');
  assert.equal(matchObservation(start, observe(start).slice(0, 9)).status, 'uncertain');
  assert.equal(matchObservation(start, observe(start.applyAlg('R U'))).status, 'uncertain');
});
test('uncertain matches never get committed and a move must be stable over time', async () => {
  const p = (await cubeEngine()).defaultPattern();
  const tracker = new StableMoveTracker(p);
  const match = { status: 'move', move: 'R', pattern: p.applyMove('R'), confidence: 1 };
  assert.equal(tracker.accept(match, 0), null);
  assert.equal(tracker.accept(match, 100), null);
  assert.equal(tracker.accept({ status: 'uncertain' }, 150), null);
  assert.equal(tracker.accept(match, 200), null);
  assert.equal(tracker.accept(match, 300), null);
  assert.equal(tracker.accept(match, 400).move, 'R');
  assert.equal(stateKey(tracker.pattern), stateKey(p.applyMove('R')));
});
test('analysis reports cancellations, mergeable turns, and gaps without claiming all rotations are waste', async () => {
  const p = (await cubeEngine()).defaultPattern();
  const entries = ['R', "R'", 'U', 'U', 'x'].map((move, i) => ({ move, time: i * 2000, source: 'camera' }));
  const report = analyzeReconstruction(p, entries, 'U', [{ start: 100, end: 2500 }]);
  assert.equal(report.turnCount, 4); assert.equal(report.rotations, 1);
  assert.ok(report.insights.some(i => i.type === 'loop'));
  assert.ok(report.insights.some(i => i.type === 'merge' && i.detail.includes('U2')));
  assert.ok(report.insights.find(i => i.type === 'rotation').detail.includes('Some are useful'));
  assert.equal(report.insights.some(i => i.type === 'pause' && i.start === 1), false);
  assert.equal(report.final.solved, false);
  assert.deepEqual(parseMoves("Rw U2’ x'"), ['r', 'U2', "x'"]);
  assert.throws(() => parseMoves('BAD'), /Unknown move/);
});
test('camera geometry samples perspective grids and rejects crossed outlines', () => {
  const points = gridPoints([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }]);
  assert.ok(Math.abs(points[4].x - 0.5) < 1e-9);
  assert.ok(Math.abs(points[0].y - 1 / 6) < 1e-9);
  assert.throws(() => gridPoints([{ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 1, y: 0 }, { x: 0, y: 1 }]), /clockwise/);
  const image = { width: 20, height: 20, data: new Uint8ClampedArray(20 * 20 * 4) };
  for (let i = 0; i < image.data.length; i += 4) { image.data[i] = 255; image.data[i + 3] = 255; }
  assert.deepEqual(sampleColors(image, [points[4]])[0], [255, 0, 0]);
});
test('color calibration separates cube colors and rejects similar centers', () => {
  const palette = { U: [240, 240, 240], D: [240, 220, 20], F: [20, 160, 50], B: [20, 60, 180], R: [180, 20, 20], L: [240, 100, 10] };
  validatePalette(palette);
  for (const face of FACES) assert.equal(classifyColor(palette[face], palette).color, face);
  assert.throws(() => validatePalette({ ...palette, R: palette.L }), /similar/);
});
