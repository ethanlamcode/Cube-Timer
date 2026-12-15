import test from 'node:test';
import assert from 'node:assert/strict';
import { cubeEngine, FACES, patternToFacelets, progressOf } from './cube-state.js';
import { validatePalette } from './vision.js';
import { calibrateFromState, VideoMoveTracker, followCubeTranslation, reconstructVideo } from './video-reconstruction.js';
import { VIDEO_OUTLINES, VIDEO_PALETTE, videoFrame, TEST_SCRAMBLE, TEST_SOLUTION } from './video-test-fixtures.js';

const initial = (await cubeEngine()).defaultPattern().applyAlg(TEST_SCRAMBLE);
const observe = pattern => patternToFacelets(pattern).flatMap((color, index) => ['U', 'F', 'R'].includes(FACES[Math.floor(index / 9)]) ? [{ color, index, confidence: 1 }] : []);
const options = { initialPattern: initial, outlines: VIDEO_OUTLINES, palette: VIDEO_PALETTE, start: 0, end: 1.6, fps: 30, followMotion: false };

test('calibrates six video colors against the actual scramble', () => {
  const palette = calibrateFromState(videoFrame(initial), VIDEO_OUTLINES, initial);
  validatePalette(palette);
  assert.deepEqual(palette, VIDEO_PALETTE);
});
test('reconstructs a complete solve from pixel frames with media timestamps', async () => {
  const result = await reconstructVideo({ ...options, readFrameAt: async time => videoFrame(initial.applyAlg(TEST_SOLUTION.slice(0, Math.min(7, Math.floor(time / .2))).join(' '))) });
  assert.deepEqual(result.entries.map(e => e.move), TEST_SOLUTION);
  assert.equal(result.gaps.length, 0);
  assert.equal(progressOf(result.finalPattern).solved, true);
  assert.equal(result.entries.every(e => e.source === 'video' && e.confirmedAt > e.time), true);
  result.entries.forEach((e, i) => assert.ok(Math.abs(e.time - (i + 1) * 200) < 35));
});
test('supports partially occluded observations but refuses underdetermined moves', () => {
  const tracker = new VideoMoveTracker(initial), observation = observe(initial.applyMove('R'));
  observation.splice(0, 3);
  assert.equal(tracker.observe(observation, 100).status, 'pending');
  assert.equal(tracker.observe(observation, 134).entry.move, 'R');
  const ambiguous = observe(initial.applyAlg('R U')).slice(0, 9);
  assert.equal(tracker.observe(ambiguous, 200).status, 'uncertain');
});
test('does not fill in missed multi-turn sequences with a solver', async () => {
  const result = await reconstructVideo({ ...options, end: .5, readFrameAt: async time => videoFrame(time < .1 ? initial : initial.applyAlg('R U')) });
  assert.deepEqual(result.entries, []);
  assert.equal(result.gaps.length, 1);
  assert.ok(result.gaps[0].end >= 490);
});
test('records obscured video intervals and resumes when evidence returns', async () => {
  const hidden = Array.from({ length: 54 }, (_, i) => i);
  const result = await reconstructVideo({ ...options, end: .5, readFrameAt: async time => videoFrame(time < .1 ? initial : initial.applyMove('R'), { hidden: time >= .1 && time < .3 ? hidden : [] }) });
  assert.deepEqual(result.entries.map(e => e.move), ['R']);
  assert.equal(result.gaps.length, 1);
  assert.ok(result.gaps[0].start < 100 && result.gaps[0].end >= 300);
});
test('rejects a wrong starting state instead of returning plausible moves', async () => {
  await assert.rejects(reconstructVideo({ ...options, readFrameAt: async () => videoFrame(initial.applyAlg('R U')) }), /starting frame does not match/);
});
test('follows small cube translations using multiple center patches', () => {
  const tracked = followCubeTranslation(videoFrame(initial), videoFrame(initial, { dx: 2, dy: 1 }), VIDEO_OUTLINES);
  assert.equal(tracked.reliable, true);
  assert.ok(Math.abs(tracked.outlines.U[0].x - VIDEO_OUTLINES.U[0].x - 2 / 319) < .0001);
  const blank = videoFrame(initial, { hidden: Array.from({ length: 54 }, (_, i) => i) });
  assert.equal(followCubeTranslation(videoFrame(initial), blank, VIDEO_OUTLINES).reliable, false);
});
test('cancellation returns a partial report and stops reading frames', async () => {
  const controller = new AbortController(); let frames = 0;
  const result = await reconstructVideo({ ...options, signal: controller.signal, readFrameAt: async () => { frames++; return videoFrame(initial); }, onProgress: p => { if (p.fraction > 0) controller.abort(); } });
  assert.equal(result.cancelled, true);
  assert.equal(frames, 6);
  assert.ok(result.analyzedUntil < 1000);
});
test('uses absolute video time when reconstructing a later segment', async () => {
  const result = await reconstructVideo({ ...options, start: 5, end: 5.5, readFrameAt: async time => videoFrame(time < 5.2 ? initial : initial.applyMove('R')) });
  assert.equal(result.entries[0].move, 'R');
  assert.ok(result.entries[0].time >= 5200 && result.entries[0].time < 5240);
});
test('flags an isolated possible move instead of silently dropping it', async () => {
  const result = await reconstructVideo({ ...options, end: .3, readFrameAt: async time => videoFrame(time >= .1 && time < .13 ? initial.applyMove('R') : initial) });
  assert.deepEqual(result.entries, []);
  assert.equal(result.gaps.length, 1);
  assert.match(result.gaps[0].reason, /only one frame/);
});
test('a pending final move stays unconfirmed and its interval stays inside the clip', async () => {
  const result = await reconstructVideo({ ...options, end: .3, readFrameAt: async time => videoFrame(time >= .29 ? initial.applyMove('R') : initial) });
  assert.deepEqual(result.entries, []);
  assert.equal(result.gaps.length, 1);
  assert.ok(result.gaps[0].end <= 300);
});
test('reconstructs turns while the whole cube shifts across the video', async () => {
  const result = await reconstructVideo({ ...options, end: .5, followMotion: true, readFrameAt: async time => videoFrame(time < .2 ? initial : initial.applyMove('R'), { dx: Math.min(12, Math.floor(time * 30)), dy: 0 }) });
  assert.deepEqual(result.entries.map(e => e.move), ['R']);
  assert.ok(result.outlines.F[0].x > VIDEO_OUTLINES.F[0].x + .03);
});
