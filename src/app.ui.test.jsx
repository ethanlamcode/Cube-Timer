import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, cleanup, within } from '@testing-library/react';
import { App } from './main';
import { randomScrambleForEvent } from 'cubing/scramble';
vi.mock('cubing/scramble', () => ({ randomScrambleForEvent: vi.fn(async () => ({ toString: () => "R U R' U' F2" })) }));
vi.mock('./scramble-preview', () => ({ createScrambleSVG: vi.fn(async (eventId, scramble) => {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', `${eventId}: ${scramble}`);
  return svg;
}) }));

async function setup() { const result = render(<App/>); await act(async () => {}); return result; }
async function advance(ms) { await act(async () => { vi.advanceTimersByTime(ms); }); }
async function holdSpace(ms = 350) { fireEvent.keyDown(document.body, { code: 'Space' }); await advance(ms); fireEvent.keyUp(document.body, { code: 'Space' }); }
function saved() { return JSON.parse(localStorage.getItem('split-v1')); }

beforeEach(() => {
  vi.mocked(randomScrambleForEvent).mockReset().mockResolvedValue({ toString: () => "R U R' U' F2" });
  const data = new Map();
  vi.stubGlobal('localStorage', { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, String(value)), clear: () => data.clear() });
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance', 'requestAnimationFrame', 'cancelAnimationFrame'] });
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('timer interactions', () => {
  it('shows session best averages with their full scramble lists and recalculates after edits and deletion', async () => {
    const solves = [10, 11, 12, 13, 14, 40, 41, 42, 43, 44, 45, 46, 47].map((seconds, i) => ({ id: `average-${i}`, event: '333', time: seconds * 1000, penalty: null, scramble: `R U2 ${Array(i + 1).fill('F').join(' ')}`, date: '2026-12-15T08:00:00Z' }));
    localStorage.setItem('split-v1', JSON.stringify({ event: '333', solves }));
    const clipboard = { writeText: vi.fn().mockResolvedValue() };
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: clipboard });
    await setup();
    expect(screen.getByText('BEST AO5').closest('article').textContent).toContain('12.00');
    expect(screen.getByText('BEST AO12').closest('article').textContent).toContain('30.50');
    fireEvent.click(screen.getByRole('button', { name: 'View session best average of 12 and scrambles' }));
    let dialog = within(screen.getByRole('dialog'));
    expect(dialog.getAllByRole('listitem')).toHaveLength(12);
    for (const solve of solves.slice(0, 12)) expect(dialog.getByText(solve.scramble)).toBeTruthy();
    expect(dialog.queryByText(solves[12].scramble)).toBeNull();
    expect(dialog.getAllByText('Excluded')).toHaveLength(2);
    fireEvent.click(dialog.getByRole('button', { name: 'Copy times and scrambles' }));
    await act(async () => {});
    expect(clipboard.writeText).toHaveBeenCalledWith(expect.stringContaining(`12. (46.00) — ${solves[11].scramble}`));
    fireEvent.click(dialog.getByRole('button', { name: 'Close dialog' }));
    fireEvent.click(screen.getByRole('button', { name: 'View session best average of 5 and scrambles' }));
    expect(within(screen.getByRole('dialog')).getAllByRole('listitem')).toHaveLength(5);
    fireEvent.click(screen.getByRole('button', { name: 'Open solve 3' }));
    fireEvent.click(screen.getByRole('button', { name: '+2 seconds' }));
    expect(screen.getByText('BEST AO5').closest('article').textContent).toContain('12.66');
    fireEvent.click(screen.getByRole('button', { name: 'Close dialog' }));
    fireEvent.click(screen.getByRole('button', { name: 'Details for solve 1' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(screen.getByText('BEST AO5').closest('article').textContent).toContain('13.66');
    fireEvent.click(screen.getByRole('button', { name: '2×2×2' }));
    await act(async () => {});
    expect(screen.getByRole('button', { name: 'View session best average of 5 and scrambles' }).disabled).toBe(true);
    expect(screen.getByText('BEST AO5').closest('article').textContent).toContain('—');
  });
  it('enables a best average as soon as enough solves are recorded', async () => {
    localStorage.setItem('split-v1', JSON.stringify({ event: '333', solves: [10, 11, 12, 13].map((seconds, i) => ({ id: `four-${i}`, event: '333', time: seconds * 1000, penalty: null, scramble: 'R2', date: '2026-12-15T08:00:00Z' })) }));
    await setup();
    expect(screen.getByRole('button', { name: 'View session best average of 5 and scrambles' }).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Start timer' }));
    await advance(1000);
    fireEvent.click(screen.getByRole('button', { name: 'Stop timer' }));
    await act(async () => {});
    expect(screen.getByText('BEST AO5').closest('article').textContent).toContain('11.00');
    expect(screen.getByRole('button', { name: 'View session best average of 5 and scrambles' }).disabled).toBe(false);
    expect(screen.getByRole('button', { name: 'View session best average of 12 and scrambles' }).disabled).toBe(true);
  });
  it('can time without a failed scramble and never records the previous scramble', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await setup();
    vi.mocked(randomScrambleForEvent).mockRejectedValueOnce(new Error('Worker failed'));
    fireEvent.click(screen.getByRole('button', { name: 'New scramble' }));
    await act(async () => {});
    expect(screen.getByRole('button', { name: 'Start timer' }).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Continue without scramble' }));
    await holdSpace();
    expect(screen.getByRole('button', { name: 'Retry' }).disabled).toBe(true);
    await advance(2300);
    fireEvent.keyDown(document.body, { code: 'KeyA' });
    await act(async () => {});
    expect(saved().solves[0]).toMatchObject({ time: 2300, scramble: '' });
    fireEvent.click(screen.getByRole('button', { name: 'Details for solve 1' }));
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByText('No scramble recorded')).toBeTruthy();
    expect(dialog.queryByRole('img')).toBeNull();
  });
  it('times out a stuck worker and ignores its late result during a solve', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    let resolve;
    vi.mocked(randomScrambleForEvent).mockImplementationOnce(() => new Promise(r => { resolve = r; }));
    await setup();
    await advance(30000);
    fireEvent.click(screen.getByRole('button', { name: 'Continue without scramble' }));
    fireEvent.click(screen.getByRole('button', { name: 'Start timer' }));
    await act(async () => { resolve({ toString: () => 'F2' }); });
    await advance(1000);
    fireEvent.click(screen.getByRole('button', { name: 'Stop timer' }));
    expect(saved().solves[0]).toMatchObject({ time: 1000, scramble: '' });
  });
  it('retries a failed request and enables normal timing after success', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(randomScrambleForEvent).mockRejectedValueOnce(new Error('Worker failed'));
    await setup();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await act(async () => {});
    expect(screen.queryByRole('button', { name: 'Continue without scramble' })).toBeNull();
    await holdSpace();
    fireEvent.keyDown(document.body, { code: 'KeyA' });
    expect(saved().solves[0].scramble).toBe("R U R' U' F2");
  });
  it('keeps camera analysis separate from timer keyboard shortcuts and saved solves', async () => {
    await setup();
    fireEvent.click(screen.getByRole('button', { name: 'Camera', exact: true }));
    await act(async () => { await vi.dynamicImportSettled(); });
    expect(screen.getByRole('button', { name: 'Enable camera' })).toBeTruthy();
    await holdSpace();
    expect(screen.queryByRole('button', { name: 'Stop timer' })).toBeNull();
    expect(saved().solves).toHaveLength(0);
    fireEvent.click(screen.getAllByRole('button', { name: 'Timer', exact: true }).at(-1));
    await act(async () => {});
    expect(screen.getByRole('button', { name: 'Start timer' })).toBeTruthy();
  });
  it('reviews the saved scramble, edits penalties without changing the recorded time, updates averages, and restores edits', async () => {
    const solves = [10, 11, 12, 13, 14].map((seconds, i) => ({ id: `solve-${i}`, event: '333', time: seconds * 1000, penalty: null, scramble: 'R2 U2', date: '2026-12-15T08:00:00Z' }));
    localStorage.setItem('split-v1', JSON.stringify({ event: '333', solves }));
    const first = await setup();
    expect(screen.getByRole('img', { name: "333: R U R' U' F2" })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Details for solve 3' }));
    await act(async () => {});
    let dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('R2 U2')).toBeTruthy();
    expect(within(dialog).getByRole('img', { name: '333: R2 U2' })).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: '+2 seconds' }));
    expect(saved().solves[2]).toMatchObject({ time: 12000, penalty: '+2', scramble: 'R2 U2' });
    expect(within(dialog).getByRole('heading', { level: 2 }).textContent).toBe('14.00+2');
    expect(screen.getByText('AVERAGE OF 5').closest('article').textContent).toContain('12.66');
    fireEvent.click(within(dialog).getByRole('button', { name: '+2 seconds' }));
    expect(saved().solves[2].penalty).toBe('+2');
    fireEvent.click(within(dialog).getByRole('button', { name: 'DNF' }));
    expect(saved().solves[2].penalty).toBe('DNF');
    fireEvent.click(within(dialog).getByRole('button', { name: 'OK — no penalty' }));
    expect(saved().solves[2].penalty).toBeNull();
    expect(within(dialog).getByRole('heading', { level: 2 }).textContent).toBe('12.00OK');
    fireEvent.click(within(dialog).getByRole('button', { name: '+2 seconds' }));
    first.unmount();
    await setup();
    fireEvent.click(screen.getByRole('button', { name: 'Details for solve 3' }));
    await act(async () => {});
    dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('button', { name: '+2 seconds' }).getAttribute('aria-pressed')).toBe('true');
    expect(within(dialog).getByRole('img', { name: '333: R2 U2' })).toBeTruthy();
  });
  it('keeps older solves editable beyond the first 50', async () => {
    const solves = Array.from({ length: 51 }, (_, i) => ({ id: `old-${i}`, event: '333', time: 10000 + i * 1000, penalty: null, scramble: 'F2', date: '2026-12-15T08:00:00Z' }));
    localStorage.setItem('split-v1', JSON.stringify({ event: '333', solves }));
    await setup();
    fireEvent.click(screen.getByRole('button', { name: 'Details for solve 1' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '+2 seconds' }));
    expect(saved().solves[0].penalty).toBe('+2');
  });
  it('requires a hold, starts on release, stops on any key and persists the solve', async () => {
    await setup();
    await holdSpace(100);
    expect(screen.queryByRole('button', { name: 'Stop timer' })).toBeNull();
    await holdSpace();
    expect(screen.getByRole('button', { name: 'Stop timer' })).toBeTruthy();
    await advance(12340);
    fireEvent.keyDown(document.body, { code: 'KeyA' });
    expect(saved().solves).toHaveLength(1);
    expect(saved().solves[0].time).toBe(12340);
    expect(saved().solves[0].penalty).toBeNull();
  });
  it('supports touch-style clicks, event-specific history and cancellation', async () => {
    await setup();
    fireEvent.click(screen.getByRole('button', { name: 'Start timer' }));
    await advance(2300);
    fireEvent.click(screen.getByRole('button', { name: 'Stop timer' }));
    await act(async () => {});
    fireEvent.click(screen.getByRole('button', { name: '2×2×2' }));
    await act(async () => {});
    expect(screen.getByText('No solves yet')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Start timer' }));
    await advance(1000);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel attempt' }));
    expect(saved().solves).toHaveLength(1);
    expect(saved().solves[0].event).toBe('333');
    fireEvent.click(screen.getByRole('button', { name: '3×3×3' }));
    await act(async () => {});
    expect(screen.getByRole('button', { name: 'Details for solve 1' })).toBeTruthy();
  });
  it.each([[14999, null], [15000, '+2'], [17000, 'DNF']])('applies inspection at %i ms as %s', async (ms, penalty) => {
    await setup();
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: 'Start timer' }));
    await advance(ms);
    fireEvent.click(screen.getByRole('button', { name: 'Start solve' }));
    await advance(5000);
    fireEvent.click(screen.getByRole('button', { name: 'Stop timer' }));
    expect(saved().solves[0].time).toBe(5000);
    expect(saved().solves[0].penalty).toBe(penalty);
  });
  it('restores solves and inspection setting after remount and disables inspection for blindfolded events', async () => {
    const first = await setup();
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: 'Start timer' }));
    fireEvent.click(screen.getByRole('button', { name: 'Start solve' }));
    await advance(1000);
    fireEvent.click(screen.getByRole('button', { name: 'Stop timer' }));
    first.unmount();
    await setup();
    expect(screen.getByRole('checkbox').checked).toBe(true);
    expect(screen.getByRole('button', { name: 'Details for solve 1' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '3×3 Blindfolded' }));
    await act(async () => {});
    expect(screen.getByRole('checkbox').disabled).toBe(true);
    expect(screen.getByRole('checkbox').checked).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Start timer' }));
    expect(screen.getByRole('button', { name: 'Stop timer' })).toBeTruthy();
  });
});
