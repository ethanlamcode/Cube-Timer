import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, cleanup, waitFor } from '@testing-library/react';
import VideoReconstruction from './VideoReconstruction';
import AnalysisWorkspace from './AnalysisWorkspace';
import { cubeEngine } from './cube-state';
import { VIDEO_OUTLINES, TEST_SCRAMBLE, TEST_SOLUTION, videoFrame } from './video-test-fixtures';
import { seekVideo } from './video-media';

let initial, currentTime = 0, player, seekDelay = 0, downloads;
beforeEach(async () => {
  initial = (await cubeEngine()).defaultPattern().applyAlg(TEST_SCRAMBLE);
  currentTime = 0; seekDelay = 0; downloads = [];
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function () { downloads.push(this.download); });
  let urlId = 0;
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => `blob:video-${++urlId}`), revokeObjectURL: vi.fn() }));
  const getUserMedia = vi.fn();
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia } });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage: vi.fn(), getImageData: () => videoFrame(initial.applyAlg(TEST_SOLUTION.slice(0, Math.min(7, Math.floor(currentTime / .2))).join(' '))) });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function upload(name = 'solve.mp4') {
  fireEvent.change(screen.getByLabelText('Solve video file'), { target: { files: [new File(['clip'], name, { type: 'video/mp4' })] } });
  player = screen.getByLabelText('Uploaded solve video');
  Object.defineProperties(player, {
    duration: { configurable: true, value: 1.6 }, readyState: { configurable: true, value: 4 },
    videoWidth: { configurable: true, value: 320 }, videoHeight: { configurable: true, value: 240 },
    currentTime: { configurable: true, get: () => currentTime, set: value => { currentTime = value; setTimeout(() => player?.dispatchEvent(new Event('seeked')), seekDelay); } },
  });
  fireEvent.loadedMetadata(player);
}
async function configure() {
  upload();
  fireEvent.change(screen.getByLabelText('Video starting scramble'), { target: { value: TEST_SCRAMBLE } });
  await calibrate();
  fireEvent.click(screen.getByLabelText('Follow small cube movements'));
}
async function calibrate() {
  fireEvent.click(screen.getByRole('button', { name: 'Use current frame as start' }));
  const overlay = screen.getByLabelText('Mark video face corners or sample a color');
  vi.spyOn(overlay, 'getBoundingClientRect').mockReturnValue({ x: 0, y: 0, top: 0, left: 0, width: 320, height: 240, right: 320, bottom: 240 });
  for (const face of ['U', 'F', 'R']) for (const point of VIDEO_OUTLINES[face]) fireEvent.click(overlay, { clientX: point.x * 320, clientY: point.y * 240 });
  fireEvent.click(screen.getByRole('button', { name: 'Sample colors from starting state' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Reconstruct solve' }).disabled).toBe(false));
}

describe('uploaded solve reconstruction', () => {
  it('selects a local video without asking for camera access and releases URLs', async () => {
    const view = render(<AnalysisWorkspace/>);
    fireEvent.click(screen.getByRole('button', { name: 'Upload video' }));
    upload();
    expect(navigator.mediaDevices.getUserMedia).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Reconstruct solve' }).disabled).toBe(true);
    upload('replacement.mp4');
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:video-1');
    view.unmount();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:video-2');
  });
  it('runs frame decoding, reconstructs a full solve, seeks to moves, edits and exports', async () => {
    const onBusyChange = vi.fn();
    render(<VideoReconstruction onBusyChange={onBusyChange}/>);
    await configure();
    fireEvent.click(screen.getByRole('button', { name: 'Reconstruct solve' }));
    expect(screen.getByLabelText('Solve video file').disabled).toBe(true);
    await waitFor(() => expect(screen.getByText('Solved state')).toBeTruthy(), { timeout: 5000 });
    expect(onBusyChange).toHaveBeenCalledWith(true);
    expect(onBusyChange).toHaveBeenLastCalledWith(false);
    expect(screen.getByLabelText('Video reconstructed moves').value).toBe(TEST_SOLUTION.join(' '));
    fireEvent.change(screen.getByLabelText('Video reconstruction move'), { target: { value: 1 } });
    await waitFor(() => expect(currentTime).toBeCloseTo(.2, 1));
    expect(screen.getByText('Move 1: R2')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Video reconstructed moves'), { target: { value: 'R2' } });
    expect(screen.getByRole('button', { name: 'Download reconstruction' }).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Apply corrections' }));
    expect(screen.getByText('Incomplete')).toBeTruthy();
    expect(screen.getByText('manual')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Download reconstruction' }));
    expect(downloads).toContain('lamtimer-video-reconstruction.json');
  });
  it('stops processing and returns partial work while unlocking navigation', async () => {
    const onBusyChange = vi.fn();
    render(<VideoReconstruction onBusyChange={onBusyChange}/>);
    await configure(); seekDelay = 30;
    fireEvent.click(screen.getByRole('button', { name: 'Reconstruct solve' }));
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 60)); });
    fireEvent.click(screen.getByRole('button', { name: 'Stop analysis' }));
    await waitFor(() => expect(screen.getByText(/partial reconstruction is ready/)).toBeTruthy());
    expect(onBusyChange).toHaveBeenLastCalledWith(false);
    expect(screen.getByLabelText('Solve video file').disabled).toBe(false);
  });
  it('rejects unsupported files and reports video decode errors', () => {
    render(<VideoReconstruction/>);
    fireEvent.change(screen.getByLabelText('Solve video file'), { target: { files: [new File(['x'], 'notes.txt', { type: 'text/plain' })] } });
    expect(screen.getByRole('alert').textContent).toContain('Choose a video file');
    upload(); fireEvent.error(player);
    expect(screen.getByRole('alert').textContent).toContain('could not be decoded');
  });
  it('resumes at a later frame using a corrected move prefix', async () => {
    render(<VideoReconstruction/>);
    await configure();
    currentTime = .4; fireEvent.timeUpdate(player);
    fireEvent.change(screen.getByLabelText('Moves before video start'), { target: { value: 'R2 B2' } });
    await calibrate();
    fireEvent.click(screen.getByRole('button', { name: 'Reconstruct solve' }));
    await waitFor(() => expect(screen.getByText('Solved state')).toBeTruthy(), { timeout: 5000 });
    expect(screen.getByLabelText('Video reconstructed moves').value).toBe(TEST_SOLUTION.join(' '));
    expect(screen.getAllByText('manual')).toHaveLength(2);
    expect(screen.getByText(/Contains manual moves/)).toBeTruthy();
  });
  it('aborts pending frame work and releases the clip when leaving', async () => {
    const onBusyChange = vi.fn();
    const view = render(<VideoReconstruction onBusyChange={onBusyChange}/>);
    await configure(); seekDelay = 100;
    fireEvent.click(screen.getByRole('button', { name: 'Reconstruct solve' }));
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
    view.unmount();
    await act(async () => {});
    expect(onBusyChange).toHaveBeenLastCalledWith(false);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:video-1');
  });
  it('cancels a pending seek and removes listeners', async () => {
    const element = document.createElement('video');
    const remove = vi.spyOn(element, 'removeEventListener');
    const controller = new AbortController();
    const pending = seekVideo(element, 2, controller.signal);
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    expect(remove).toHaveBeenCalledWith('seeked', expect.any(Function));
  });
});
