import React from 'react';
import { beforeEach, afterEach, describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import CameraAnalysis from './CameraAnalysis';
import { cubeEngine, patternToFacelets, FACES } from './cube-state';
import { gridPoints, scanCorners } from './vision';

vi.mock('./cube-state', async importOriginal => {
  const actual = await importOriginal();
  return { ...actual, recoverScramble: vi.fn(async facelets => ({ pattern: await actual.faceletsToPattern(facelets), scramble: 'R U F2 L D B2 R2', solution: "R2 B2 D' L' F2 U' R'" })) };
});

const PALETTE = { U: [240, 240, 240], D: [240, 220, 20], F: [20, 160, 50], B: [20, 60, 180], R: [180, 20, 20], L: [240, 100, 10] };
const OUTLINES = { U: [{ x: .05, y: .2 }, { x: .3, y: .2 }, { x: .3, y: .65 }, { x: .05, y: .65 }], F: [{ x: .37, y: .2 }, { x: .62, y: .2 }, { x: .62, y: .65 }, { x: .37, y: .65 }], R: [{ x: .69, y: .2 }, { x: .94, y: .2 }, { x: .94, y: .65 }, { x: .69, y: .65 }] };
function syntheticFrame(samples) {
  const width = 640, height = 480, data = new Uint8ClampedArray(width * height * 4);
  for (const { point, color } of samples) {
    const cx = Math.round(point.x * (width - 1)), cy = Math.round(point.y * (height - 1));
    for (let y = cy - 10; y <= cy + 10; y++) for (let x = cx - 10; x <= cx + 10; x++) { const i = (y * width + x) * 4; data.set([...PALETTE[color], 255], i); }
  }
  return { width, height, data };
}
function scanFrame(facelets, face) { return syntheticFrame(gridPoints(scanCorners(640, 480)).map((point, i) => ({ point, color: facelets[FACES.indexOf(face) * 9 + i] }))); }
function viewFrame(pattern) { const state = patternToFacelets(pattern); return syntheticFrame(Object.entries(OUTLINES).flatMap(([face, corners]) => gridPoints(corners).map((point, i) => ({ point, color: state[FACES.indexOf(face) * 9 + i] })))); }
async function flush() { await act(async () => {}); }
async function advance(ms) { await act(async () => vi.advanceTimersByTime(ms)); }

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'performance'] });
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
  vi.stubGlobal('MediaRecorder', undefined);
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('camera analysis mode', () => {
  it('requests video only after a click and handles denied permission', async () => {
    const getUserMedia = vi.fn().mockRejectedValue(Object.assign(new Error('denied'), { name: 'NotAllowedError' }));
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia } });
    render(<CameraAnalysis/>);
    expect(getUserMedia).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Enable camera' })); await flush();
    expect(getUserMedia).toHaveBeenCalledWith(expect.objectContaining({ audio: false }));
    expect(screen.getByRole('alert').textContent).toContain('Camera access was denied');
  });
  it('stops a camera stream that resolves after leaving the page', async () => {
    let resolve;
    const pending = new Promise(r => { resolve = r; });
    const stop = vi.fn();
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: vi.fn(() => pending) } });
    const view = render(<CameraAnalysis/>);
    fireEvent.click(screen.getByRole('button', { name: 'Enable camera' }));
    view.unmount();
    await act(async () => resolve({ getTracks: () => [{ stop }] }));
    expect(stop).toHaveBeenCalledOnce();
  });
  it('analyzes a manual solve, replays it, and recalculates after corrections', async () => {
    render(<CameraAnalysis/>);
    fireEvent.click(screen.getByText('Manual reconstruction'));
    fireEvent.change(screen.getByRole('textbox', { name: 'Starting scramble' }), { target: { value: 'R U' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Solve moves' }), { target: { value: "F F' U' R'" } });
    fireEvent.click(screen.getByRole('button', { name: 'Analyze moves' })); await flush();
    expect(screen.getByText('Solved state')).toBeTruthy();
    expect(screen.getByText('Returns to the same state')).toBeTruthy();
    expect(screen.getByText('Combine consecutive turns')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Previous move' }));
    expect(screen.getByText("Move 3: U'")).toBeTruthy();
    fireEvent.change(screen.getByRole('textbox', { name: 'Reconstructed moves' }), { target: { value: "U'" } });
    expect(screen.getByRole('button', { name: 'Download report' }).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Apply corrections' }));
    expect(screen.getByText('Incomplete')).toBeTruthy();
    expect(screen.getByRole('slider', { name: 'Replay move' }).max).toBe('1');
  });
  it('scans real synthetic frames, calibrates three faces, tracks a turn, and releases the camera', async () => {
    const stop = vi.fn(), track = { stop, addEventListener: vi.fn() };
    const stream = { getTracks: () => [track], getVideoTracks: () => [track] };
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: vi.fn().mockResolvedValue(stream), enumerateDevices: vi.fn().mockResolvedValue([]) } });
    let frame;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage: vi.fn(), getImageData: () => frame });
    const onBusyChange = vi.fn();
    render(<CameraAnalysis onBusyChange={onBusyChange}/>);
    fireEvent.click(screen.getByRole('button', { name: 'Enable camera' })); await flush();
    const feed = screen.getByLabelText('Live camera feed');
    Object.defineProperties(feed, { readyState: { value: 4, configurable: true }, videoWidth: { value: 640, configurable: true }, videoHeight: { value: 480, configurable: true } });
    fireEvent.loadedMetadata(feed);
    const initial = (await cubeEngine()).defaultPattern().applyAlg('R U F2 L D B2 R2');
    const facelets = patternToFacelets(initial);
    for (const face of ['F', 'R', 'B', 'L', 'U', 'D']) {
      frame = scanFrame(facelets, face);
      fireEvent.click(screen.getByRole('button', { name: /^Capture .* face$/ }));
    }
    expect(screen.getByText('Review detected colors')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm scan' })); await flush();
    expect(screen.getByText('Align your view')).toBeTruthy();
    const overlay = screen.getByLabelText('Click the face corners to align tracking');
    vi.spyOn(overlay, 'getBoundingClientRect').mockReturnValue({ x: 0, y: 0, top: 0, left: 0, width: 640, height: 480, right: 640, bottom: 480 });
    for (const face of ['U', 'F', 'R']) for (const point of OUTLINES[face]) fireEvent.click(overlay, { clientX: point.x * 640, clientY: point.y * 480 });
    frame = viewFrame(initial); await advance(90);
    expect(screen.getByRole('button', { name: 'Start tracking' }).disabled).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Start tracking' }));
    expect(onBusyChange).toHaveBeenCalledWith(true);
    frame = viewFrame(initial.applyMove('B')); await advance(360);
    fireEvent.click(screen.getByRole('button', { name: 'Stop & review' }));
    expect(screen.getByRole('textbox', { name: 'Reconstructed moves' }).value).toBe('B');
    expect(screen.getByText('Incomplete')).toBeTruthy();
    expect(stop).toHaveBeenCalled();
    expect(onBusyChange).toHaveBeenCalledWith(false);
    expect(screen.getByText(/Video recording unavailable/)).toBeTruthy();
  });
});
